import { getTursoDb } from "./db-turso.ts";
import { getFleetUpload } from "./fleet-uploads.ts";

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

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
  const db = await getTursoDb();
  const result = await db.execute({
    sql: `SELECT i.id AS image_id, i.account_id, i.image_url, a.email, a.game,
                 t.vehicle_name, t.description, t.design_notes, t.confidence
            FROM fleet_image_analysis t
            JOIN fleet_account_images i ON i.id = t.image_id
            JOIN accounts a ON a.id = i.account_id
           WHERE a.user_id = ? AND t.status = 'analyzed'
           ORDER BY t.confidence DESC, t.analyzed_at DESC
           LIMIT 120`,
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
    imageUrl: String(row.image_url),
  }));
}

/** Answer against only this user's image-analysis index. */
export async function askFleetVehicleQuestion(
  question: string,
  matches: FleetVehicleMatch[],
): Promise<{ answer: string; imageIds: number[] }> {
  if (!matches.length) return { answer: "I haven't analysed any account vehicle photos yet. Image analysis runs in the background; please check back after the next processing run.", imageIds: [] };
  const context = matches.map((m) => ({
    accountId: m.accountId,
    accountLabel: m.accountLabel,
    game: m.game,
    imageId: m.imageId,
    vehicleName: m.vehicleName,
    description: m.description,
    designNotes: m.designNotes,
    confidence: m.confidence,
  }));
  const raw = await geminiJson(
    `You are the private vehicle finder for Fleet Ledger. Answer the user's question using ONLY the supplied analysed image records. Find likely matches even when names are approximate (for example Chrysler/300C and a Demon-style design). Never invent an account or vehicle. If several are plausible, list them and explain the visual cues. If none match, say so and ask for another clue. Keep the answer concise. Return JSON only: {"answer":"...","imageIds":[numeric image IDs for the strongest matches]}.\n\nUser question: ${question}\n\nAnalysed records:\n${JSON.stringify(context)}`,
  );
  const parsed = JSON.parse(raw) as { answer?: unknown; imageIds?: unknown };
  const allowed = new Set(matches.map((match) => match.imageId));
  const imageIds = Array.isArray(parsed.imageIds)
    ? parsed.imageIds.map(Number).filter((id) => Number.isInteger(id) && allowed.has(id)).slice(0, 8)
    : [];
  return {
    answer: typeof parsed.answer === "string"
      ? parsed.answer.slice(0, 1800)
      : "I couldn't confidently match that description. Try another detail, such as the colour or livery.",
    imageIds,
  };
}
