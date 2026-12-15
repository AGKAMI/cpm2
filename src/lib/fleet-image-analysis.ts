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
  // Note: integer columns come back as strings from the libsql HTTP client —
  // coerce with Number() on every use (see MEMORY.md pitfall).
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
  return res.rows.map((r: any) => {
    const imageUrl = String(r.image_url);
    return {
      imageId: Number(r.id),
      accountId: Number(r.account_id),
      userId: Number(r.user_id),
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
  // Accept either a bare array or {"results": [...]} or {"analyses": [...]}.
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

  // Load every byte first; a missing upload marks only its own image failed.
      const parts: GeminiPart[] = [{ text: PROMPT }];
      const usable: { image: UnanalyzedImage; base64: string }[] = [];
      const mimes: string[] = [];
      const errors: string[] = [];
      const db = await getFleetDb();
    for (const image of images) {
      let upload = await getFleetUpload(image.filename);
      if (!upload) {
        // Three legacy rows (account 44) stored the URL with the file
        // extension stripped, so the exact filename misses. Resolve by the
        // server-generated uuid prefix instead of dropping the image.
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

  usable.forEach(({ base64 }, i) => {
      parts.push({
        inline_data: { mime_type: mimes[i] ?? "image/jpeg", data: base64 },
      });
    });

  if (usable.length === 0) {
    return { analyzed: 0, failed: images.length, errors };
  }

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

  // Persist per image: parsed rows -> done row; unparsed -> error row so the
    // next pass can retry exactly the ones Gemini missed.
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
    if (r.failed > 0 && r.analyzed === 0) break; // stop burning calls on a systematic failure
  }
  return { analyzed, failed, errors };
}

/**
 * Ask "which account has <car>" — every analysis row for the user's fleet is
 * fed to Gemini as the context, with account numbers it can point at.
 */
export async function askFleetQuestion(
  userId: number,
  question: string,
): Promise<{
  answer: string;
  accountId: number | null;
  vehicleName: string;
  evidenceImageId: number | null;
  matchedCount: number;
}> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error("GEMINI_API_KEY not configured");
  }

  const db = await getFleetDb();
  await ensureTable(db);
  const res = await db.execute({
    sql: `
      SELECT an.image_id, an.account_id, a.email, an.vehicle_name, an.description
      FROM fleet_image_analyses an
      JOIN accounts a ON a.id = an.account_id
      WHERE an.user_id = ?1 AND an.status = 'done'
      ORDER BY an.analyzed_at DESC`,
    args: [userId],
  });

  const entries = res.rows.map((r: any) => ({
    imageId: Number(r.image_id),
    accountId: Number(r.account_id),
    email: String(r.email),
    vehicleName: String(r.vehicle_name),
    description: String(r.description),
  }));

  const context =
    entries.length === 0
      ? "(no analyzed vehicles yet)"
      : entries
          .map(
            (e: any, i: number) =>
              `${i + 1}. account ${e.accountId} (${e.email}) - ${e.vehicleName || "UNKNOWN"} - ${e.description}`,
          )
          .join("\n");

  const prompt = `You are KAMI's fleet memory. Below is the logged inventory of analysed garage screenshots (account number, vehicle, description).

INVENTORY:
${context}

KAMI asks: ${question}

Answer with JSON only:
{"answer": "<short direct answer naming the account and vehicle>", "account_id": <number or null>, "vehicle_name": "<best matching vehicle name or ''>", "evidence_image_id": <the inventory entry's image id (number) or null>, "confidence": "high|medium|low"}`;

  const response = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`gemini http ${response.status}: ${body.slice(0, 160)}`);
  }
  const data = (await response.json()) as GeminiResponse;
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    parsed = { answer: cleaned.slice(0, 300), account_id: null };
  }
  return {
    answer: String(parsed.answer ?? "No answer came back."),
    accountId: parsed.account_id == null ? null : Number(parsed.account_id),
    vehicleName: String(parsed.vehicle_name ?? ""),
    evidenceImageId: parsed.evidence_image_id == null ? null : Number(parsed.evidence_image_id),
    matchedCount: entries.length,
  };
}