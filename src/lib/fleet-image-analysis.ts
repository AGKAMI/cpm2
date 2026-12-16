import { getTursoDb } from "./db-turso.ts";
import { getFleetUpload } from "./fleet-uploads.ts";
import {
  fleetImageDisplayUrl,
  isFleetPhotoLookup,
  isFleetPhotoLookupIntent,
  matchFleetImageDescriptions,
  topFleetPhotoMatches,
} from "./fleet-image-matching.ts";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

/** Human-verified notes for the fleet gallery photos already present in this repository.
 * They are matched by stable upload filename, then linked to whichever account-image
 * row references that URL when the automatic backfill discovers it. Descriptions
 * intentionally distinguish visible facts from uncertain model/trim guesses.
 */
const MANUAL_GALLERY_ANNOTATIONS: Record<string, {
  vehicleName: string;
  description: string;
  designNotes: string;
  confidence: number;
}> = {
  "1fe422a3-d9bf-47b8-98ba-79d33ae13967.png": {
    vehicleName: "Volkswagen Golf Mk7 hatchback (olive-gold build)",
    description: "Rear three-quarter screenshot of a very low five-door Volkswagen Golf Mk7 hatchback. The body reads as dark olive/bronze metallic in this light; the exact paint name is not visible. A large black roof cargo box, dark rear glass, silver multi-spoke wheels and a black rear diffuser are visible. The rear plate reads SS AG KAMI G. The image does not show enough evidence to confirm a GTI/R trim.",
    designNotes: "Custom lowered stance; large silver multi-spoke rims; black roof cargo box; black rear valance/diffuser; quad exhaust tips (two per side); dark tint; custom South African-style plate SS AG KAMI G.",
    confidence: 0.9,
  },
  "4aec9be3-c5a5-4649-b3a5-f72bbd45f0f0.png": {
    vehicleName: "Volkswagen Golf Mk7 VR6-badged hatchback (blue-grey)",
    description: "Side/rear three-quarter view of a blue-grey five-door Volkswagen Golf Mk7 hatchback. A VR6 badge is visible on the rear quarter and another on the front fender; the screenshot does not prove factory engine specification. It has a black roof cargo box, dark tint, an extremely lowered stance, black-and-machined-face multi-spoke wheels, a small white rear-quarter-window decal, and twin exhaust outlets at the left rear.",
    designNotes: "Blue-grey paint; black roof box; deep drop/low ride height; black and polished split-spoke rims; dark glass; visible VR6 emblems; small round white rear side-window decal; twin left-side exhaust tips.",
    confidence: 0.92,
  },
  "6aadfb37-e1c5-43cb-9bdb-276f130dba9c.png": {
    vehicleName: "Volkswagen Golf Mk7 VR6-badged hatchback (blue-grey, front view)",
    description: "Front three-quarter screenshot of the same distinctive blue-grey Volkswagen Golf Mk7 seen in the matching side/rear photo: VR6 fender badge, black roof box, dark glass, very low stance, and black multi-spoke wheels. The front has a black grille and deep black lower bumper/lip; the headlamps show bright white elements and amber strips. The badge indicates VR6 styling/marking, not independently verified engine specification.",
    designNotes: "Blue-grey paint; lowered nearly to the ground; black multi-spoke rims; roof box; dark tint; VR6 fender badge; black front grille and deep front lip; white headlight elements with amber light strip.",
    confidence: 0.94,
  },
  "9672d653-5d31-4c61-b44d-62140cd6673b.png": {
    vehicleName: "Black BMW M5 Competition (likely F90 generation)",
    description: "Close rear three-quarter view of a black BMW M5 Competition sedan. The trunk badge visibly reads M5 Competition; the body and tail-lamp shape appear consistent with the F90 generation, but the exact generation is a visual estimate. It has dark glass, black wheels, a carbon-fibre-look trunk lip spoiler, quad exhaust outlets, red/black interior visible through the rear glass, and a custom plate reading SS AG KAMI G.",
    designNotes: "Black paint; M5 Competition trunk badge; likely F90 shape; carbon-look lip spoiler; dark tint; quad exhaust; black wheels; custom SS AG KAMI G plate. No major exterior livery is visible.",
    confidence: 0.9,
  },
  "e8821c7e-4204-44a9-a79c-3c99214479ee.png": {
    vehicleName: "Two Volkswagen Golf hatchbacks in one screenshot (cream foreground; dark grey background)",
    description: "The frame contains two separate Volkswagen Golf-style hatchbacks and a player avatar. Foreground: a pale cream/yellow lowered hatchback, partly cropped and obscured by the avatar, with a black roof cargo box, dark windows, silver multi-spoke wheels and a black front lip. Background: a dark grey Golf-style hatchback with a black roof box, black lower grille and a red/orange illuminated VW roundel. A nearby game overlay reads K.ONE, 1126 HP and 1233 NM; this is screenshot HUD context, not sufficient to assign those figures to either specific car. Do not assume both cars belong to the same account without account-level evidence.",
    designNotes: "Foreground build: cream/yellow paint, roof box, low stance, silver multi-spoke rims, black front lip. Background build: dark grey paint, roof box, black grille/lower bumper and red/orange illuminated VW badge. Two cars are visible; ownership of the background car is uncertain.",
    confidence: 0.82,
  },
};

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
};

function responseText(data: GeminiResponse): string {
  return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
}

async function geminiJson(prompt: string, image?: { mimeType: string; base64: string }): Promise<string> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error("Gemini is not configured (GEMINI_API_KEY missing).");
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  if (image) parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
  const response = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
    }),
    signal: AbortSignal.timeout(11_000),
  });
  if (!response.ok) throw new Error(`Gemini request failed (HTTP ${response.status}).`);
  return responseText((await response.json()) as GeminiResponse);
}

/** Queue newly uploaded images for the scheduled analyzer. */
export async function queueFleetImageAnalysis(
  images: Array<{ id: number; accountId: number }>,
): Promise<void> {
  if (!images.length) return;
  const db = await getTursoDb();
  for (const image of images) {
    await db.execute({
      sql: `INSERT OR IGNORE INTO fleet_image_analysis (image_id, account_id, status)
            VALUES (?, ?, 'pending')`,
      args: [image.id, image.accountId],
    });
  }
}

/** Import completed descriptions written by the previous plural-table analyzer. */
export async function importLegacyFleetImageAnalyses(userId: number): Promise<void> {
  if (!Number.isInteger(userId) || userId <= 0) return;
  const db = await getTursoDb();
  const legacyTable = await db.execute({
    sql: `SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'fleet_image_analyses' LIMIT 1`,
    args: [],
  });
  if (!legacyTable.rows.length) return;

  // Older Hermes/analyzer runs wrote verified descriptions to
  // fleet_image_analyses (plural). The current chat reads fleet_image_analysis
  // (singular), so copy completed rows across instead of asking Gemini to
  // analyse those same images again. Scope both sides to the signed-in owner.
  await db.execute({
    sql: `INSERT INTO fleet_image_analysis
            (image_id, account_id, status, vehicle_name, description, design_notes, confidence, analyzed_at, error)
          SELECT i.id, i.account_id, 'analyzed', legacy.vehicle_name, legacy.description, '', NULL, legacy.analyzed_at, ''
            FROM fleet_image_analyses legacy
            JOIN fleet_account_images i ON i.id = legacy.image_id
            JOIN accounts a ON a.id = i.account_id
           WHERE a.user_id = ?
             AND legacy.user_id = ?
             AND legacy.status IN ('done', 'analyzed')
          ON CONFLICT(image_id) DO UPDATE SET
            account_id = excluded.account_id,
            status = 'analyzed',
            vehicle_name = excluded.vehicle_name,
            description = excluded.description,
            design_notes = '',
            confidence = NULL,
            analyzed_at = excluded.analyzed_at,
            error = ''
          WHERE fleet_image_analysis.status IN ('pending', 'processing', 'failed')`,
    args: [userId, userId],
  });
}

/**
 * Analyze a bounded batch. Also discovers legacy images with no analysis row,
 * so the same cron pass gradually backfills existing account galleries.
 */
export async function analyzeFleetImageBatch(limit = 4): Promise<{ analyzed: number; failed: number; remaining: number }> {
  const db = await getTursoDb();
  await db.execute({
    sql: `INSERT OR IGNORE INTO fleet_image_analysis (image_id, account_id, status)
          SELECT i.id, i.account_id, 'pending'
            FROM fleet_account_images i
            LEFT JOIN fleet_image_analysis a ON a.image_id = i.id
           WHERE a.image_id IS NULL
           ORDER BY i.uploaded_at ASC
           LIMIT ?`,
    args: [limit * 3],
  });
  const staleBefore = new Date(Date.now() - 10 * 60_000).toISOString();
  const pending = await db.execute({
    sql: `SELECT a.image_id, a.account_id, i.image_url
            FROM fleet_image_analysis a
            JOIN fleet_account_images i ON i.id = a.image_id
           WHERE a.status IN ('pending', 'failed')
              OR (a.status = 'processing' AND a.analyzed_at < ?)
           ORDER BY i.uploaded_at ASC
           LIMIT ?`,
    args: [staleBefore, limit],
  });

  let analyzed = 0;
  let failed = 0;
  for (const row of pending.rows) {
    const imageId = Number(row.image_id);
    const claimTime = new Date().toISOString();
    const claimed = await db.execute({
      sql: `UPDATE fleet_image_analysis
               SET status = 'processing', analyzed_at = ?
             WHERE image_id = ?
               AND (status IN ('pending', 'failed') OR (status = 'processing' AND analyzed_at < ?))`,
      args: [claimTime, imageId, staleBefore],
    });
    // Another concurrent post-response/cron worker claimed it first.
    if (claimed.affectedRowCount === 0) continue;
    try {
      const filename = decodeURIComponent(String(row.image_url).split("/").pop() ?? "");
      const manual = MANUAL_GALLERY_ANNOTATIONS[filename];
      if (manual) {
        await db.execute({
          sql: `UPDATE fleet_image_analysis
                   SET status = 'analyzed', vehicle_name = ?, description = ?, design_notes = ?, confidence = ?, analyzed_at = ?, error = ''
                 WHERE image_id = ?`,
          args: [manual.vehicleName, manual.description, manual.designNotes, manual.confidence, new Date().toISOString(), imageId],
        });
        analyzed++;
        continue;
      }
      const upload = filename ? await getFleetUpload(filename) : null;
      if (!upload) throw new Error("Image file not found in fleet storage.");
      if (!upload.contentType.startsWith("image/")) throw new Error("Stored file is not an image.");
      const raw = await geminiJson(
        `Analyze this Car Parking Multiplayer account-gallery screenshot/photo. Describe the visible vehicle(s), focusing on make/model/body style, colour, modifications, livery, decals, wheels, and distinctive design. Do not infer account credentials or personal data. If no vehicle is identifiable, say so clearly. Return JSON only: {"vehicleName":"best concise vehicle name or Unknown vehicle","description":"visual description","designNotes":"distinctive tuning/livery details","confidence":0.0}. confidence must be 0 to 1.`,
        { mimeType: upload.contentType, base64: upload.buffer.toString("base64") },
      );
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const vehicleName = typeof parsed.vehicleName === "string" ? parsed.vehicleName.slice(0, 160) : "Unknown vehicle";
      const description = typeof parsed.description === "string" ? parsed.description.slice(0, 1800) : "";
      const designNotes = typeof parsed.designNotes === "string" ? parsed.designNotes.slice(0, 1200) : "";
      const confidence = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, parsed.confidence)) : null;
      await db.execute({
        sql: `UPDATE fleet_image_analysis
                 SET status = 'analyzed', vehicle_name = ?, description = ?, design_notes = ?, confidence = ?, analyzed_at = ?, error = ''
               WHERE image_id = ?`,
        args: [vehicleName, description, designNotes, confidence, new Date().toISOString(), imageId],
      });
      analyzed++;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image analysis failed.";
      await db.execute({
        sql: `UPDATE fleet_image_analysis SET status = 'failed', error = ?, analyzed_at = ? WHERE image_id = ?`,
        args: [message.slice(0, 500), new Date().toISOString(), imageId],
      });
      failed++;
    }
  }
  const rest = await db.execute({ sql: `SELECT COUNT(*) AS count FROM fleet_image_analysis WHERE status IN ('pending', 'processing', 'failed')`, args: [] });
  return { analyzed, failed, remaining: Number(rest.rows[0]?.count ?? 0) };
}

export type FleetVehicleMatch = {
  imageId: number;
  accountId: number;
  accountLabel: string;
  game: string;
  vehicleName: string;
  description: string;
  designNotes: string;
  confidence: number | null;
  imageUrl: string;
};

/** Restrict vehicle search context to the authenticated owner's accounts. */
export async function fleetVehicleSearchContext(userId: number): Promise<FleetVehicleMatch[]> {
  await importLegacyFleetImageAnalyses(userId);
  const db = await getTursoDb();
  const result = await db.execute({
    sql: `SELECT i.id AS image_id, i.account_id, i.image_url, a.email, a.game,
                 t.vehicle_name, t.description, t.design_notes, t.confidence
            FROM fleet_image_analysis t
            JOIN fleet_account_images i ON i.id = t.image_id
            JOIN accounts a ON a.id = i.account_id
           WHERE a.user_id = ? AND t.status = 'analyzed'
           ORDER BY t.analyzed_at DESC, i.id DESC`,
    args: [userId],
  });
  return result.rows.map((row) => ({
    imageId: Number(row.image_id),
    accountId: Number(row.account_id),
    accountLabel: String(row.email),
    game: String(row.game),
    vehicleName: String(row.vehicle_name ?? ""),
    description: String(row.description ?? ""),
    designNotes: String(row.design_notes ?? ""),
    confidence: row.confidence === null ? null : Number(row.confidence),
    imageUrl: fleetImageDisplayUrl(Number(row.account_id), String(row.image_url ?? "")),
  }));
}

/** Non-secret account facts available to the authenticated fleet owner. */
export type FleetLedgerAccount = {
  accountId: number;
  accountLabel: string;
  game: string;
  cash: number;
  coins: number;
  cars: number;
  baseSlots: number;
  extraSlots: number;
  notes: string;
  archived: boolean;
};

export async function fleetLedgerAccountContext(userId: number): Promise<FleetLedgerAccount[]> {
  const db = await getTursoDb();
  const result = await db.execute({
    sql: `SELECT id, email, game, cash, coins, cars, base_slots, slots, notes, archived
            FROM accounts
           WHERE user_id = ?
           ORDER BY archived ASC, updated_at DESC
           LIMIT 300`,
    args: [userId],
  });
  return result.rows.map((row) => ({
    accountId: Number(row.id),
    accountLabel: String(row.email),
    game: String(row.game),
    cash: Number(row.cash ?? 0),
    coins: Number(row.coins ?? 0),
    cars: Number(row.cars ?? 0),
    baseSlots: Number(row.base_slots ?? 0),
    extraSlots: Number(row.slots ?? 0),
    notes: String(row.notes ?? "").slice(0, 600),
    archived: Number(row.archived) === 1,
  }));
}

function relevantImageRecords(question: string, matches: FleetVehicleMatch[]): FleetVehicleMatch[] {
  const terms = question.toLowerCase().match(/[a-z0-9]{2,}/g) ?? [];
  const ignored = new Set(["which", "what", "where", "have", "with", "does", "that", "this", "from", "account", "show", "find", "tell", "about", "vehicle", "car"]);
  const useful = [...new Set(terms.filter((term) => !ignored.has(term)))];
  return [...matches]
    .map((match) => {
      const searchable = `${match.accountLabel} ${match.game} ${match.vehicleName} ${match.description} ${match.designNotes}`.toLowerCase();
      const score = useful.reduce((total, term) => total + (searchable.includes(term) ? (match.vehicleName.toLowerCase().includes(term) ? 4 : 1) : 0), 0);
      return { match, score };
    })
    .sort((a, b) => b.score - a.score || (b.match.confidence ?? 0) - (a.match.confidence ?? 0))
    .slice(0, 40)
    .map(({ match }) => match);
}

/** General Gemini chat grounded in this owner's ledger records and image analyses. */
export async function askFleetLedgerQuestion(
  question: string,
  matches: FleetVehicleMatch[],
  accounts: FleetLedgerAccount[],
  history: Array<{ role: "user" | "assistant"; text: string }> = [],
): Promise<{ answer: string; imageIds: number[]; accountIds: number[] }> {
  if (!accounts.length) {
    return { answer: "I can't see any Fleet Ledger accounts for this signed-in profile yet. Check that you're in the right account, then try again.", imageIds: [], accountIds: [] };
  }
  const partialDescriptionHits = matchFleetImageDescriptions(question, matches);
  if (isFleetPhotoLookupIntent(question) || isFleetPhotoLookup(question, partialDescriptionHits)) {
    const descriptionHits = matchFleetImageDescriptions(question, matches, 8, true);
    if (!descriptionHits.length) {
      return {
        answer: partialDescriptionHits.length
          ? "I found partial description matches, but none mention every detail you asked for. I won't present a partial hit as a confirmed match. No photos were re-analysed—try a different spelling or one distinctive detail."
          : "I couldn't find a saved photo description matching those details. No photos were re-analysed—try a different spelling or a shorter description.",
        imageIds: [],
        accountIds: [],
      };
    }
    const topHits = topFleetPhotoMatches(descriptionHits);
    const matchedImages = topHits.map((hit) => hit.record);
    const labels = matchedImages.map((image) =>
      `${image.vehicleName || "Analysed vehicle"} — ${image.accountLabel} (${image.game.toUpperCase()}, account #${image.accountId})`,
    );
    return {
      answer: `I matched your question against the saved photo descriptions—no image re-analysis needed.\n${labels.map((label) => `• ${label}`).join("\n")}`,
      imageIds: matchedImages.map((image) => image.imageId),
      accountIds: [...new Set(matchedImages.map((image) => image.accountId))],
    };
  }

  const selectedImages = relevantImageRecords(question, matches);
  const safeAccounts = accounts.map(({ accountId, accountLabel, game, cash, coins, cars, baseSlots, extraSlots, notes, archived }) => ({
    accountId, accountLabel, game, cash, coins, cars, baseSlots, extraSlots, notes, archived,
  }));
  const imageContext = selectedImages.map((match) => ({
    accountId: match.accountId,
    accountLabel: match.accountLabel,
    game: match.game,
    imageId: match.imageId,
    vehicleName: match.vehicleName,
    description: match.description,
    designNotes: match.designNotes,
    confidence: match.confidence,
  }));
  const raw = await geminiJson(
    `You are the private Gemini assistant for this user's Fleet Ledger. Answer questions about their accounts, recorded balances/vehicle counts/notes, and the vehicles/designs visible in their analysed account photos. Use ONLY the supplied account and image records as factual sources. Conversation history may resolve follow-ups but is not a source of new facts. Never invent an account, vehicle, balance, or modification. Never reveal or ask for passwords, credentials, tokens, or secrets; none are supplied. For visual questions, explain which visible details support a match, flag uncertain model/trim guesses, and give the account email and account number when known. For ledger questions, state which field your answer uses. If the data does not answer the question, say what is missing. For vehicle/account lookups, name an account only when relevant analysed-image evidence supports it. If there are no analysed images, say the photos are still being indexed and you cannot confirm a match yet; do not claim the vehicle is absent from the ledger. Keep answers useful and concise. Return JSON only: {"answer":"...","accountIds":[numeric account IDs you are confident match, otherwise []],"imageIds":[numeric image IDs that support those account matches, if any]}. Include every matching account ID explicitly; never invent IDs.\n\nRecent conversation:\n${JSON.stringify(history)}\n\nUser question: ${question}\n\nOwner's account records:\n${JSON.stringify(safeAccounts)}\n\nRelevant analysed gallery images:\n${JSON.stringify(imageContext)}`,
  );
  const parsed = JSON.parse(raw) as { answer?: unknown; imageIds?: unknown; accountIds?: unknown };
  const allowedImages = new Set(selectedImages.map((match) => match.imageId));
  const imageIds = Array.isArray(parsed.imageIds)
    ? parsed.imageIds.map(Number).filter((id) => Number.isInteger(id) && allowedImages.has(id)).slice(0, 8)
    : [];
  const allowedAccounts = new Set(accounts.map((account) => account.accountId));
  const accountIds = new Set<number>();
  if (Array.isArray(parsed.accountIds)) {
    for (const value of parsed.accountIds) {
      const id = Number(value);
      if (Number.isInteger(id) && allowedAccounts.has(id)) accountIds.add(id);
    }
  }
  // Use verified image-to-account links as another source of result cards.
  for (const imageId of imageIds) {
    const image = selectedImages.find((entry) => entry.imageId === imageId);
    if (image) accountIds.add(image.accountId);
  }
  // Backstop when Gemini states "Account 73" in text but omits structured IDs.
  const answer = typeof parsed.answer === "string"
    ? parsed.answer.slice(0, 1800)
    : "I couldn't find a reliable answer in the Fleet Ledger data I can access.";
  for (const match of answer.matchAll(/\baccount\s*(?:#|number\s*)?(\d+)\b/gi)) {
    const id = Number(match[1]);
    if (allowedAccounts.has(id)) accountIds.add(id);
  }
  return { answer, imageIds, accountIds: [...accountIds].slice(0, 8) };
}
