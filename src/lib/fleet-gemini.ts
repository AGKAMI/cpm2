/**
 * FLEET LEDGER — Gemini over account images.
 *
 * The same vision pattern as the trade desk's identify route (inline base64,
 * JSON-only reply, key read server-side only), reused for the ledger's job:
 * the model names the vehicle in an account image and writes its own
 * description, and later answers "which account has X" purely from the log
 * it built. No human tagging anywhere in the loop.
 */

const MODEL = "gemini-2.5-flash";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
};

export function geminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

async function callGemini(parts: unknown[], temperature: number): Promise<string> {
  const key = process.env.GEMINI_API_KEY!.trim();
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: { responseMimeType: "application/json", temperature },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) {
    throw new Error(`Gemini refused the image (HTTP ${response.status}).`);
  }
  const data = (await response.json()) as GeminiResponse;
  return (
    data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? ""
  );
}

function parseJsonObject<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    // The model sometimes wraps JSON in prose or a code fence — pull the
    // first {...} block out before giving up.
    const match = /\{[\s\S]*\}/.exec(text);
    if (match) {
      try {
        return JSON.parse(match[0]) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

export type VehicleAnalysis = { vehicleName: string; description: string };

/**
 * Name and describe the vehicle in one account image. The prompt asks for a
 * JSON object; anything unparseable falls back to the raw text so a model
 * hiccup degrades to a worse description instead of a lost image.
 */
export async function analyzeVehicleImage(
  imageBase64: string,
  mimeType: string,
): Promise<VehicleAnalysis> {
  const text = await callGemini(
    [
      {
        text: `This is a photo from a Car Parking Multiplayer account (CPM1 or CPM2 garage/showroom).
Identify the ONE vehicle it shows and describe it for a searchable fleet log.
Reply with JSON only: {"vehicleName": "<make model and trim, e.g. CHRYSLER 300C>", "description": "<2-4 sentences: body style, colour, livery/design, wheels, visible modifications, anything distinctive>"}
Rules:
- Name the actual car make and model; add the trim/generation only when it is genuinely visible.
- The description is what a later search will read: mention colour, design/livery, wheels and any distinctive mods explicitly.
- If the image shows no vehicle (a UI screenshot, a logo, a person), reply {"vehicleName": "UNKNOWN", "description": "<what the image actually shows>"}.`,
      },
      { inline_data: { mime_type: mimeType, data: imageBase64 } },
    ],
    0,
  );
  const parsed = parseJsonObject<VehicleAnalysis>(text);
  if (!parsed || typeof parsed.vehicleName !== "string" || !parsed.vehicleName.trim()) {
    return { vehicleName: "UNKNOWN", description: text.slice(0, 500) };
  }
  return {
    vehicleName: parsed.vehicleName.trim(),
    description: typeof parsed.description === "string" ? parsed.description.trim() : "",
  };
}

export type VehicleChatAnswer = {
  answer: string;
  /** Account ids named in the answer, for tap-through links (best effort). */
  accountIds: number[];
};

/**
 * Answer "which account has X" from the log. The log is the ONLY source —
 * the question and the descriptions go in, a plain-text answer plus the
 * account ids it referenced come out.
 */
export async function answerVehicleQuestion(
  question: string,
  log: Array<{ accountId: number; accountName: string; vehicleName: string; description: string }>,
): Promise<VehicleChatAnswer> {
  const context = log
    .map(
      (row) =>
        `[account ${row.accountId}] ${row.accountName}\n  - ${row.vehicleName}: ${row.description || "(no description)"}`,
    )
    .join("\n");
  const text = await callGemini(
    [
      {
        text: `You are the Fleet Ledger's vehicle search. The log below lists every analysed vehicle, grouped by the account it was photographed in.

Rules:
- Answer ONLY from the log. If nothing matches, say so plainly and name the closest matches if any.
- Name the account(s) explicitly and quote the vehicle name exactly as logged.
- Keep the answer to 2-3 sentences.
- End your reply with a line "ACCOUNTS: <comma-separated account ids you referenced>" (or "ACCOUNTS:" if none).

LOG:
${context}`,
      },
      { text: `Question: ${question}` },
    ],
    0.2,
  );
  const ids: number[] = [];
  const idLine = /ACCOUNTS:\s*([0-9,\s]*)/.exec(text);
  if (idLine) {
    for (const id of idLine[1].split(",")) {
      const n = Number(id.trim());
      if (Number.isSafeInteger(n) && !ids.includes(n)) ids.push(n);
    }
  }
  // Strip the ACCOUNTS: trailer from the shown answer.
  const answer = text.replace(/\n?ACCOUNTS:\s*[0-9,\s]*$/, "").trim();
  return { answer: answer || "Gemini could not answer from the current log.", accountIds: ids };
}