/**
 * FLEET LEDGER — Gemini vision (single-image second opinion).
 *
 * Dual-model split (KAMI 2026-12-17): nemotron classifies every upload (the
 * backlog's reference dialect); Gemini runs as the SECOND OPINION on risky
 * rows only — new catalog models, named liveries, HD-badge calls, UNKNOWNs —
 * and as the failover when NVIDIA rate-limits or errors.
 *
 * One image per call: the output shape is field-for-field identical to
 * NvidiaVisionResult so the two reads compare directly, no translation.
 */

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

const TIMEOUT_MS = 90_000;

/** Field-for-field identical to NvidiaVisionResult so reads compare directly. */
export type GeminiVisionResult = {
  vehicleName: string;
  brand: string;
  bodyType: string;
  colour: string;
  livery: string;
  hdBadge: string;
  stance: string;
  description: string;
};

const PROMPT = `You label garage screenshots from Car Parking Multiplayer (CPM) accounts.
Identify the ONE hero vehicle and classify it for a searchable fleet catalog.
Reply with JSON only, no markdown fences:
{"vehicle_name": "<exact in-game car name if readable (make + model), else best guess>", "brand": "<make only, e.g. CHRYSLER>", "body_type": "<SEDAN|COUPE|CONVERTIBLE|PICKUP|SUV|HATCHBACK|WAGON|VAN|TRUCK|UNKNOWN>", "colour": "<dominant colour: WHITE|BLACK|GREY|RED|BLUE|GREEN|YELLOW|ORANGE|PURPLE|PINK|BROWN|GOLD|SILVER|CHROME|OTHER>", "livery": "<named custom design/decal if any, e.g. DEMON, SUBUWU, LIBERTY WALK, else NONE>", "hd_badge": "<HD|STOCK|NONE: HD = realistic aftermarket badge render; STOCK = plain CPM badge; NONE = no badge visible>", "stance": "<LOWERED|WIDEBODY|LIFTED|OFFROAD|RACE|DRIFT|SHOW|STOCK|UNKNOWN>", "description": "<2-4 sentences: body style, colour, livery/design, wheels, stance, distinctive mods>"}
If no readable vehicle is shown, reply: {"vehicle_name": "UNKNOWN", "brand": "", "body_type": "UNKNOWN", "colour": "UNKNOWN", "livery": "NONE", "hd_badge": "NONE", "stance": "UNKNOWN", "description": "<what the image actually shows>"}.`;

export function geminiVisionKey(): string | null {
  return process.env.GEMINI_API_KEY?.trim() || null;
}

function extractJson(text: string): Record<string, unknown> {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```$/, "")
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (!m) throw new Error(`gemini vision returned no JSON: ${text.slice(0, 120)}`);
    return JSON.parse(m[0]) as Record<string, unknown>;
  }
}

/** Describe one image with Gemini. Throws on transport/parse failure. */
export async function describeImageWithGemini(
  base64: string,
  mimeType: string,
): Promise<GeminiVisionResult> {
  const key = geminiVisionKey();
  if (!key) throw new Error("GEMINI_API_KEY not configured");

  const response = await fetch(GEMINI_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: PROMPT },
          { inline_data: { mime_type: mimeType, data: base64 } },
        ],
      }],
      generationConfig: { responseMimeType: "application/json", temperature: 0 },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`gemini http ${response.status}: ${body.slice(0, 160)}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!text.trim()) throw new Error("gemini returned empty content");

  const o = extractJson(text);
  return {
    vehicleName: String(o.vehicle_name ?? o.vehicleName ?? "").trim() || "UNKNOWN",
    brand: String(o.brand ?? "").trim(),
    bodyType: String(o.body_type ?? o.bodyType ?? "").trim(),
    colour: String(o.colour ?? "").trim(),
    livery: String(o.livery ?? "").trim(),
    hdBadge: String(o.hd_badge ?? o.hdBadge ?? "").trim(),
    stance: String(o.stance ?? "").trim(),
    description: String(o.description ?? "").trim(),
  };
}