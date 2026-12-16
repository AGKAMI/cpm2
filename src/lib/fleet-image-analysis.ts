/**
 * FLEET LEDGER — Gemini image analysis.
 *
 * Every account image gets named + described by Gemini so the "quick chat"
 * endpoint can answer "which account has <car>" without KAMI walking each
 * account by hand.
 *
 * Design constraints (measured, not assumed):
 * - Free-tier Gemini caps ~500 calls/day; 1,054 existing images would burn
 *   3 days at one image per call. So images are analyzed in BATCHES of up to
 *   BATCH_SIZE per request (~176 calls total).
 * - Image bytes live in the fleet_uploads table (DB-backed, serverless-safe),
 *   read through getFleetUpload — never from a user-supplied path.
 * - The table is created lazily (idempotent) so no migration file is needed.
 */

import { getFleetUpload } from "@/lib/fleet-uploads";
import { getFleetDb } from "@/lib/db-turso";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

/** Images per Gemini request (vision calls degrade past ~6 in one go). */
export const BATCH_SIZE = 6;

/** Server-side call timeout — larger batches legitimately take longer. */
const CALL_TIMEOUT_MS = 120_000;

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS fleet_image_analyses (
  image_id     INTEGER PRIMARY KEY,
  account_id   INTEGER NOT NULL,
  user_id      INTEGER NOT NULL,
  vehicle_name TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'done',
  error        TEXT NOT NULL DEFAULT '',
  analyzed_at  TEXT NOT NULL DEFAULT (datetime('now'))
)`;

let tableReady = false;

async function ensureTable(db: Awaited<ReturnType<typeof getFleetDb>>): Promise<void> {
  if (tableReady) return;
  await db.execute({ sql: CREATE_TABLE, args: [] });
  tableReady = true;
}

export type AnalysisRow = {
  imageId: number;
  accountId: number;
  vehicleName: string;
  description: string;
};

export type UnanalyzedImage = {
  imageId: number;
  accountId: number;
  userId: number;
  filename: string;
};

/**
 * Images with no analysis row yet, oldest-uploaded first (so backfills
 * proceed in the order they were added). Ownership comes from the join —
 * only the caller's own accounts are ever returned.
 */
export async function listUnanalyzedImages(
  userId: number,
  limit = BATCH_SIZE,
): Promise<UnanalyzedImage[]> {
  const db = await getFleetDb();
  await ensureTable(db);
  const res = await db.execute({
    sql: `
      SELECT i.id, i.account_id, a.user_id, i.image_url
      FROM fleet_account_images i
      JOIN accounts a ON a.id = i.account_id
      WHERE a.user_id = ?1
        AND NOT EXISTS (
          SELECT 1 FROM fleet_image_analyses an WHERE an.image_id = i.id
        )
      ORDER BY i.uploaded_at ASC
      LIMIT ?2`,
    args: [userId, limit],
  });
  return res.rows.map((r: unknown) => {
    const row = r as Record<string, unknown>;
    const imageUrl = String(row.image_url);
    return {
      imageId: Number(row.id),
      accountId: Number(row.account_id),
      userId: Number(row.user_id),
      filename: imageUrl.split("/").pop() ?? "",
    };
  });
}

const PROMPT = `You label garage screenshots from Car Parking Multiplayer (CPM) accounts.
For EACH image you receive, answer with one JSON object:
{"index": <the image's 1-based position>, "vehicle_name": "<exact in-game car name if readable (make + model), otherwise best guess>", "description": "<paint/livery: base color, decal/stripe/livery design name (e.g. demon more power), wheels, stance, body mods, anything visually distinctive, in <= 40 words>"}
Rules:
- JSON only, no markdown fences.
- The vehicle is the centred/hero car in the garage shot, not background traffic or UI.
- If an image shows no readable car, still answer: vehicle_name "UNKNOWN", description "no readable vehicle".`;

type GeminiPart = { text?: string; inline_data?: { mime_type: string; data: string } };
type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
};

type ParsedAnalysis = { index: number; vehicleName: string; description: string };

/** Content type from the stored upload row, with the filename as backup. */
function mimeFromName(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

function parseAnalyses(text: string, count: number): ParsedAnalysis[] {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return [];
  }
  const arr: unknown = Array.isArray(parsed)
    ? parsed
    : (parsed as Record<string, unknown>)?.results ??
      (parsed as Record<string, unknown>)?.analyses;
  if (!Array.isArray(arr)) return [];
  const out: ParsedAnalysis[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const idx = Number(o.index);
    if (!Number.isFinite(idx) || idx < 1 || idx > count) continue;
    out.push({
      index: idx,
      vehicleName: String(o.vehicle_name ?? o.vehicleName ?? "").trim() || "UNKNOWN",
      description: String(o.description ?? "").trim(),
    });
  }
  return out;
}

/** Run Gemini over one batch of already-listed images and persist results. */
export async function analyzeImageBatch(
  images: UnanalyzedImage[],
): Promise<{ analyzed: number; failed: number; errors: string[] }> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    return { analyzed: 0, failed: images.length, errors: ["GEMINI_API_KEY not configured"] };
  }

  const parts: GeminiPart[] = [{ text: PROMPT }];
  const usable: { image: UnanalyzedImage; base64: string }[] = [];
  const mimes: string[] = [];
  const errors: string[] = [];
  const db = await getFleetDb();

  for (const image of images) {
    let upload = await getFleetUpload(image.filename);
    if (!upload) {
      const stem = image.filename.split(".")[0];
      if (stem) {
        const hit = await db.execute({
          sql: `SELECT filename FROM fleet_uploads WHERE filename LIKE ?1 LIMIT 1`,
          args: [`${stem}%`],
        });
        const real = hit.rows[0]?.[0] ? String(hit.rows[0][0]) : "";
        if (real) {
          upload = await getFleetUpload(real);
          image.filename = real;
        }
      }
    }
    if (!upload) {
      errors.push(`image ${image.imageId}: upload bytes missing`);
      continue;
    }
    usable.push({ image, base64: upload.buffer.toString("base64") });
    mimes.push(upload.contentType || mimeFromName(image.filename));
  }

  if (usable.length === 0) {
    return { analyzed: 0, failed: images.length, errors };
  }

  usable.forEach(({ base64 }, i) => {
    parts.push({
      inline_data: { mime_type: mimes[i] ?? "image/jpeg", data: base64 },
    });
  });

  let text = "";
  try {
    const response = await fetch(GEMINI_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0 },
      }),
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`gemini http ${response.status}: ${body.slice(0, 160)}`);
    }
    const data = (await response.json()) as GeminiResponse;
    text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!text.trim()) throw new Error("gemini returned empty content");
  } catch (err) {
    return {
      analyzed: 0,
      failed: usable.length,
      errors: [...errors, `gemini call: ${(err as Error).message.slice(0, 160)}`],
    };
  }

  const parsed = parseAnalyses(text, usable.length);
  if (parsed.length === 0) {
    return {
      analyzed: 0,
      failed: usable.length,
      errors: [...errors, `gemini response unparseable: ${text.slice(0, 120)}`],
    };
  }

  await ensureTable(db);
  let analyzed = 0;
  let failed = 0;
  for (let i = 0; i < usable.length; i++) {
    const { image } = usable[i];
    const hit = parsed.find((p) => p.index === i + 1);
    try {
      if (hit) {
        await db.execute({
          sql: `INSERT INTO fleet_image_analyses
                  (image_id, account_id, user_id, vehicle_name, description, status)
                VALUES (?1, ?2, ?3, ?4, ?5, 'done')
                ON CONFLICT(image_id) DO UPDATE SET
                  vehicle_name = excluded.vehicle_name,
                  description = excluded.description,
                  status = 'done',
                  error = '',
                  analyzed_at = datetime('now')`,
          args: [image.imageId, image.accountId, image.userId, hit.vehicleName, hit.description],
        });
        analyzed++;
      } else {
        await db.execute({
          sql: `INSERT INTO fleet_image_analyses (image_id, account_id, user_id, status, error)
                VALUES (?1, ?2, ?3, 'error', 'gemini returned no entry for this image')
                ON CONFLICT(image_id) DO UPDATE SET status = 'error', error = excluded.error`,
          args: [image.imageId, image.accountId, image.userId],
        });
        failed++;
        errors.push(`image ${image.imageId}: no entry in gemini response`);
      }
    } catch (err) {
      failed++;
      errors.push(`image ${image.imageId} write: ${(err as Error).message.slice(0, 120)}`);
    }
  }
  return { analyzed, failed, errors };
}

/**
 * Drain a bounded number of batches for one user. Used by the upload hook
 * (small: the just-uploaded images) and the backfill script (loops until
 * unanalyzed is empty).
 */
export async function analyzeUserImages(
  userId: number,
  maxBatches = 1,
): Promise<{ analyzed: number; failed: number; errors: string[] }> {
  let analyzed = 0;
  let failed = 0;
  const errors: string[] = [];
  for (let i = 0; i < maxBatches; i++) {
    const batch = await listUnanalyzedImages(userId, BATCH_SIZE);
    if (batch.length === 0) break;
    const r = await analyzeImageBatch(batch);
    analyzed += r.analyzed;
    failed += r.failed;
    errors.push(...r.errors);
    if (r.failed > 0 && r.analyzed === 0) break;
  }
  return { analyzed, failed, errors };
}

export type FleetAccountHit = {
  accountId: number;
  email: string;
  notes: string;
  game: string;
  vehicleName: string;
  description: string;
};

/**
 * Ask "which account has <car>?".
 *
 * RETRIEVAL IS SQL, NOT THE LLM. Measured failure (2026-12-15): asking Gemini
 * to pick one row out of ~1,030 logged analyses made it latch onto bombastic
 * tokens - a "white Chrysler with the demon design" query came back "Dodge
 * Charger SUPER BEE", because LLMs rank by salience, not by filters. So:
 *
 * 1. The question is tokenised and pre-filtered IN SQL against vehicle_name /
 *    description, then scored in JS (name hit = 3, description hit = 1).
 * 2. Only the top shortlist is phrased by Gemini into a human sentence.
 * 3. The account cards are the SQL hits themselves - correct by construction,
 *    not by Gemini goodwill. If Gemini's sentence disagrees with the cards,
 *    the cards win.
 */

const STOPWORDS = new Set([
  "which", "what", "where", "who", "how", "the", "a", "an", "and", "or", "of",
  "for", "with", "has", "have", "me", "my", "find", "show", "give", "get",
  "account", "accounts", "car", "cars", "vehicle", "please", "there", "is",
  "in", "on", "at", "to", "does", "did", "do", "any", "that", "this", "design",
  "one", "some", "can", "you", "your", "it", "its", "was", "were", "be", "been",
]);

/** Small alias map so "demon" also reaches "demonic face" rows. */
const ALIASES: Record<string, string[]> = {
  demon: ["demonic"],
  demonic: ["demon"],
};

function extractKeywords(question: string): string[] {
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const expanded = new Set(words);
  for (const w of words) {
    for (const alt of ALIASES[w] ?? []) expanded.add(alt);
  }
  return [...expanded];
}

export async function askFleetQuestion(
  userId: number,
  question: string,
): Promise<{
  answer: string;
  vehicleName: string;
  matches: FleetAccountHit[];
  matchedCount: number;
}> {
  const db = await getFleetDb();
  await ensureTable(db);

  const keywords = extractKeywords(question);
  if (keywords.length === 0) {
    return {
      answer: "Give me a car name, colour, or livery to look for (e.g. white Chrysler demon).",
      vehicleName: "",
      matches: [],
      matchedCount: 0,
    };
  }

  // Step 1 - SQL pre-filter: only rows hitting at least one keyword survive.
  const likeClauses = keywords
    .map((_, i) => `(an.vehicle_name LIKE ?${i + 1} OR an.description LIKE ?${i + 1})`)
    .join(" OR ");
  const res = await db.execute({
    sql: `
      SELECT an.image_id, an.account_id, a.email, a.notes, a.game, an.vehicle_name, an.description
      FROM fleet_image_analyses an
      JOIN accounts a ON a.id = an.account_id
      WHERE an.user_id = ?0 AND an.status = 'done'
        AND an.vehicle_name != 'UNKNOWN'
        AND (${likeClauses})`,
    args: [
      { type: "integer", value: userId },
      ...keywords.map((k) => ({ type: "text", value: `%${k}%` })),
    ],
  });

  type Entry = {
    imageId: number;
    accountId: number;
    email: string;
    notes: string;
    game: string;
    vehicleName: string;
    description: string;
    score: number;
  };
  const entries: Entry[] = res.rows.map((r: unknown) => {
    const row = r as Record<string, unknown>;
    const name = String(row.vehicle_name ?? "").toLowerCase();
    const desc = String(row.description ?? "").toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (name.includes(kw)) score += 3;
      if (desc.includes(kw)) score += 1;
    }
    return {
      imageId: Number(row.image_id),
      accountId: Number(row.account_id),
      email: String(row.email),
      notes: String(row.notes ?? ""),
      game: String(row.game ?? ""),
      vehicleName: String(row.vehicle_name ?? ""),
      description: String(row.description ?? ""),
      score,
    };
  });

  entries.sort((a, b) => b.score - a.score);
  const top = entries.slice(0, 8);
  if (top.length === 0 || top[0].score === 0) {
    return {
      answer: `Nothing in the fleet ledger matches "${question}". Log the garage screen and it'll be searchable.`,
      vehicleName: "",
      matches: [],
      matchedCount: 0,
    };
  }

  // Step 2 - Gemini phrases the sentence from the SHORTLIST only.
  const shortlist = top
    .map((e) => `- account ${e.accountId} (${e.email || "no email"}): ${e.vehicleName} - ${e.description}`)
    .join("\n");
  const prompt = `Fleet question: "${question}"

These are the only matching vehicles from KAMI's logged inventory:
${shortlist}

Write one short, direct sentence naming the vehicle that best answers the question and which account holds it (use the exact account number above). No markdown.`;

  let answerText = `${top[0].vehicleName} is in account ${top[0].accountId}${top[0].email ? ` (${top[0].email})` : ""}.${top.length > 1 ? ` ${top.length} close matches in the ledger.` : ""}`;
  const key = process.env.GEMINI_API_KEY?.trim();
  if (key) {
    try {
      const response = await fetch(GEMINI_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0 },
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (response.ok) {
        const data = (await response.json()) as GeminiResponse;
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
        if (text) answerText = text;
      }
    } catch {
      // Deterministic fallback sentence already set above - never fail on Gemini.
    }
  }

  // Step 3 - cards are the SQL hits, scored order, capped at 8 distinct accounts.
  const matches: FleetAccountHit[] = [];
  const seen = new Set<number>();
  for (const e of top) {
    if (seen.has(e.accountId)) continue;
    seen.add(e.accountId);
    matches.push({
      accountId: e.accountId,
      email: e.email,
      notes: e.notes,
      game: e.game,
      vehicleName: e.vehicleName,
      description: e.description,
    });
  }

  return {
    answer: answerText,
    vehicleName: top[0].vehicleName,
    matches,
    matchedCount: top.length,
  };
}
