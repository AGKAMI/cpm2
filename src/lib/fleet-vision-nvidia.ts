/**
 * FLEET LEDGER — NVIDIA vision (single-image structured analysis).
 *
 * KAMI: "we can't rely on Gemini." The catalog backlog (1,054 images) was
 * labeled by this exact model, so uploads must match its dialect or new rows
 * would sit outside the labeled majority. One image per call — nemotron-vl
 * takes a single image_url data URI, unlike Gemini's multi-image batches.
 *
 * Model behavior on this endpoint (measured 2026-12-15..17):
 * - The JSON answer sometimes arrives in `content`, sometimes inside
 *   `reasoning_content`, sometimes fenced. All three are handled.
 * - Batches degrade past ~6, so single-image calls are the reliable shape.
 */

const NVIDIA_ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions";

export const NVIDIA_VISION_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

const TIMEOUT_MS = 90_000;

export type NvidiaVisionResult = {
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
{"vehicle_name": "<exact in-game car name if readable (make + model), else best guess>", "brand": "<make only, e.g. CHRYSLER>", "body_type": "<SEDAN|COUPE|CONVERTIBLE|PICKUP|SUV|HATCHBACK|WAGON|VAN|TRUCK|UNKNOWN>", "colour": "<dominant colour: WHITE|BLACK|GREY|RED|BLUE|GREEN|YELLOW|ORANGE|PURPLE|PINK|BROWN|GOLD|SILVER|MULTI>", "livery": "<named custom design/decal if any, e.g. DEMON, SUBUWU, LIBERTY WALK, else NONE>", "hd_badge": "<HD|STOCK|NONE: HD = realistic aftermarket badge render; STOCK = plain CPM badge; NONE = no badge visible>", "stance": "<LOWERED|WIDEBODY|LIFTED|OFFROAD|RACE|DRIFT|SHOW|STOCK|UNKNOWN>", "description": "<2-4 sentences: body style, colour, livery/design, wheels, stance, distinctive mods>"}
If no readable vehicle is shown, reply: {"vehicle_name": "UNKNOWN", "brand": "", "body_type": "UNKNOWN", "colour": "UNKNOWN", "livery": "NONE", "hd_badge": "NONE", "stance": "UNKNOWN", "description": "<what the image actually shows>"}.`;

export function nvidiaVisionKey(): string | null {
  return process.env.NVIDIA_API_KEY?.trim() || null;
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
    if (!m) throw new Error(`nvidia vision returned no JSON: ${text.slice(0, 120)}`);
    return JSON.parse(m[0]) as Record<string, unknown>;
  }
}

/** Describe one image. Throws on transport/parse failure — callers record it. */
export async function describeImageWithNvidia(
  base64: string,
  mimeType: string,
): Promise<NvidiaVisionResult> {
  const key = nvidiaVisionKey();
  if (!key) throw new Error("NVIDIA_API_KEY not configured");

  const response = await fetch(NVIDIA_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: NVIDIA_VISION_MODEL,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: PROMPT },
            { type: "image_url", image_url: { url: `data:${mimeType};base64,${base64}` } },
          ],
        },
      ],
      max_tokens: 8000,
      stream: false,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`nvidia http ${response.status}: ${body.slice(0, 160)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
  };
  const msg = data.choices?.[0]?.message;
  const text = msg?.content || msg?.reasoning_content || "";
  if (!text.trim()) throw new Error("nvidia returned empty content");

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