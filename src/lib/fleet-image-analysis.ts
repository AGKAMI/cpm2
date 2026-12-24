import { getTursoDb } from "./db-turso.ts";
import { getFleetUpload } from "./fleet-uploads.ts";
import { CAR_CATALOG, carByCode } from "./car-catalog.ts";
import { isGameType } from "./constants.ts";
import {
  extractFleetVehicleBrand,
  fleetImageAnchorTerms,
  fleetImageDisplayUrl,
  fleetImageQueryTermCount,
  filterFleetBadgeCloseupHits,
  isFleetBadgeCloseupQuery,
  isFleetPhotoLookup,
  isFleetPhotoSearchContinuation,
  isFleetPhotoLookupIntent,
  safeFleetVehicleLabel,
  matchFleetImageDescriptions,
  topFleetPhotoMatches,
} from "./fleet-image-matching.ts";

export const FLEET_IMAGE_ANALYSIS_VERSION = 3;

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
};

function responseText(data: GeminiResponse): string {
  return data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim() ?? "";
}

function modelText(value: string): string[] {
  return value.toLocaleLowerCase("en").replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter(Boolean);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Remove unconfirmed catalog-model claims from a saved description. A Gemini
 * label such as "Volkswagen Golf" is not enough to name a Golf when the photo
 * only shows a VW emblem or cropped panel. Keep the make and visible details.
 */
export function safeFleetImageDescription(input: {
  description: string;
  brandName: string;
  fallbackName: string;
  modelName?: string;
  modelConfidence?: number | null;
  modelEvidence?: string;
  subjectType?: string;
  selectedModel?: string;
}): string {
  const text = input.description.trim();
  const supported = Boolean(input.selectedModel) || (
    input.subjectType === "vehicle"
    && Boolean(input.modelName?.trim())
    && (input.modelConfidence ?? 0) >= 0.92
    && ["readable_model_badge", "distinctive_full_body"].includes(input.modelEvidence ?? "")
  );
  if (!text || supported) return text;

  const brand = modelText(input.brandName || extractFleetVehicleBrand(input.fallbackName));
  if (!brand.length) return text;
  const candidates = new Set<string>();
  const addSuffix = (value: string) => {
    const tokens = modelText(value);
    for (let index = 0; index <= tokens.length - brand.length; index++) {
      if (brand.every((word, offset) => tokens[index + offset] === word)) {
        const suffix = tokens.slice(index + brand.length).filter((word) => !["vehicle", "car", "model", "unconfirmed"].includes(word));
        if (suffix.length) {
          candidates.add(suffix.join(" "));
          for (const token of suffix) if (/^mk\d+$/i.test(token)) candidates.add(token);
        }
        return;
      }
    }
  };
  addSuffix(input.fallbackName);
  for (const car of CAR_CATALOG) addSuffix(car.name);

  let safe = text;
  let changed = false;
  for (const phrase of [...candidates].sort((a, b) => b.length - a.length)) {
    const pattern = phrase.split(" ").map(escapeRegExp).join("[\\s-]+");
    const matcher = new RegExp(`\\b(?:(?:likely|probably|possibly|appears to be|identified as|recognizable as)\\s+(?:a|an|the)?\\s+)?${pattern}\\b(?![\\s-]+badge\\b)`, "ig");
    safe = safe.replace(matcher, () => {
      changed = true;
      return "";
    });
  }
  if (changed) {
    safe = safe
      .replace(/\b(?:likely|probably|possibly)\s+(?:to be\s+)?(?:a|an|the)\s+(?:[a-z0-9-]+\s+)?generation\b/gi, "")
      .replace(/\bgeneration\b/gi, "")
      .replace(/\s+([,.;:])/g, "$1")
      .replace(/([,;:])\s*([,;:])/g, "$1")
      .replace(/,\s*,/g, ",")
      .replace(/\s{2,}/g, " ")
      .replace(/\b(?:a|an|the)\s+(?=hatchback|sedan|coupe|suv|wagon|pickup|van|truck|vehicle)\b/gi, "")
      .trim();
  }
  if (!/model unconfirmed/i.test(safe)) safe = `${safe.replace(/[.\s]+$/, "")}. Model unconfirmed.`;
  return safe;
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
            analysis_version = 0,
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
              OR (a.status = 'analyzed' AND a.analysis_version < ${FLEET_IMAGE_ANALYSIS_VERSION})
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
               AND (status IN ('pending', 'failed') OR (status = 'processing' AND analyzed_at < ?) OR (status = 'analyzed' AND analysis_version < ${FLEET_IMAGE_ANALYSIS_VERSION}))`,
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
        `Analyze this account-gallery image for visual search. Describe the main visible subject or item(s), including vehicles, clothing, bags, accessories, animals, places, or other objects. For a vehicle, a readable manufacturer badge/logo may identify the MAKE only. A Volkswagen roundel means Volkswagen; it does not prove Golf, Passat, Touareg, or any other model. Never infer a model from a make badge, grille emblem, taillight, or cropped panel. A model is allowed only when a model-specific name/trim is clearly readable (not just the brand logo), or when enough of the full vehicle body is visible to distinguish one model confidently. Close-ups of badges, grilles, trunk lids, bumpers, or partial panels are not a distinctive full-body view. Require modelConfidence at least 0.92 and modelEvidence set to readable_model_badge or distinctive_full_body. Otherwise set modelName to empty, modelEvidence to make_badge_only or unclear, and vehicleName to the make plus “model unconfirmed”. The description and designNotes must also avoid naming or guessing any unconfirmed model; describe only visible details and explicitly say the model is unconfirmed. Do not infer account credentials or personal data. If no useful subject is identifiable, say so clearly. Return JSON only: {"subjectType":"vehicle, non_vehicle, or unknown","brandName":"visible vehicle make or empty string","modelName":"specific model only when strongly supported, otherwise empty string","modelConfidence":0.0,"modelEvidence":"readable_model_badge, distinctive_full_body, make_badge_only, unclear, or not_applicable","vehicleName":"brand plus confirmed model, or brand plus model unconfirmed; never guess an unconfirmed model","description":"plain-language visual description with searchable details and no unsupported model names","designNotes":"distinctive visible details, or empty string; no unsupported model names","confidence":0.0}. Confidence values must be 0 to 1.`,
        { mimeType: upload.contentType, base64: upload.buffer.toString("base64") },
      );
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const rawVehicleName = typeof parsed.vehicleName === "string" ? parsed.vehicleName.slice(0, 160) : "Unknown item";
      const rawDescription = typeof parsed.description === "string" ? parsed.description.slice(0, 1800) : "";
      const rawDesignNotes = typeof parsed.designNotes === "string" ? parsed.designNotes.slice(0, 1200) : "";
      const subjectType = ["vehicle", "non_vehicle", "unknown"].includes(String(parsed.subjectType)) ? String(parsed.subjectType) : "unknown";
      const brandName = (typeof parsed.brandName === "string" ? parsed.brandName.trim().slice(0, 80) : "")
        || extractFleetVehicleBrand(`${rawVehicleName} ${rawDescription} ${rawDesignNotes}`);
      const proposedModel = typeof parsed.modelName === "string" ? parsed.modelName.trim().slice(0, 80) : "";
      const modelEvidence = typeof parsed.modelEvidence === "string" ? parsed.modelEvidence.slice(0, 40) : "unclear";
      const modelConfidence = typeof parsed.modelConfidence === "number" && Number.isFinite(parsed.modelConfidence)
        ? Math.max(0, Math.min(1, parsed.modelConfidence)) : 0;
      const modelName = modelConfidence >= 0.92 && ["readable_model_badge", "distinctive_full_body"].includes(modelEvidence)
        ? proposedModel : "";
      const description = safeFleetImageDescription({
        description: rawDescription, brandName, fallbackName: rawVehicleName,
        modelName, modelConfidence, modelEvidence, subjectType,
      });
      const designNotes = safeFleetImageDescription({
        description: rawDesignNotes, brandName, fallbackName: rawVehicleName,
        modelName, modelConfidence, modelEvidence, subjectType,
      });
      const vehicleName = subjectType === "vehicle" || brandName
        ? safeFleetVehicleLabel({ brandName, modelName, modelConfidence, modelEvidence, subjectType: "vehicle", fallbackName: rawVehicleName })
        : rawVehicleName;
      const confidence = typeof parsed.confidence === "number" && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(1, parsed.confidence)) : null;
      await db.execute({
        sql: `UPDATE fleet_image_analysis
                 SET status = 'analyzed', vehicle_name = ?, brand_name = ?, model_name = ?, model_confidence = ?, model_evidence = ?, subject_type = ?, description = ?, design_notes = ?, confidence = ?, analysis_version = ${FLEET_IMAGE_ANALYSIS_VERSION}, analyzed_at = ?, error = ''
               WHERE image_id = ?`,
        args: [vehicleName, brandName, modelName, modelConfidence, modelEvidence, subjectType, description, designNotes, confidence, new Date().toISOString(), imageId],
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
  brandName?: string;
  modelName?: string;
  modelConfidence?: number | null;
  modelEvidence?: string;
  subjectType?: string;
  selectedVehicle?: { code: number; name: string; game: "cpm1" | "cpm2" } | null;
  analysisVersion?: number;
  displayDescription?: string;
  description: string;
  designNotes: string;
  confidence: number | null;
  imageUrl: string;
};

/** Restrict visual-search context to every image in the authenticated owner's accounts. */
export async function fleetVehicleSearchContext(userId: number): Promise<FleetVehicleMatch[]> {
  await importLegacyFleetImageAnalyses(userId);
  const db = await getTursoDb();
  const result = await db.execute({
    sql: `SELECT i.id AS image_id, i.account_id, i.image_url, a.email, a.game,
                 t.vehicle_name, t.brand_name, t.model_name, t.model_confidence, t.model_evidence, t.subject_type,
                 t.selected_vehicle_code, t.selected_vehicle_game, t.analysis_version, t.description, t.design_notes, t.confidence
            FROM fleet_image_analysis t
            JOIN fleet_account_images i ON i.id = t.image_id
            JOIN accounts a ON a.id = i.account_id
           WHERE a.user_id = ? AND t.status = 'analyzed'
           ORDER BY t.analyzed_at DESC, i.id DESC`,
    args: [userId],
  });
  return result.rows.map((row) => {
    const vehicleName = String(row.vehicle_name ?? "");
    const description = String(row.description ?? "");
    const designNotes = String(row.design_notes ?? "");
    const brandName = String(row.brand_name ?? "") || extractFleetVehicleBrand(`${vehicleName} ${description} ${designNotes}`);
    const modelName = String(row.model_name ?? "");
    const modelConfidence = row.model_confidence === null || row.model_confidence === undefined ? null : Number(row.model_confidence);
    const modelEvidence = String(row.model_evidence ?? "");
    const subjectType = String(row.subject_type ?? "");
    const analysisVersion = Number(row.analysis_version ?? 0);
    const selectedGame = isGameType(String(row.selected_vehicle_game ?? "")) ? String(row.selected_vehicle_game) as "cpm1" | "cpm2" : null;
    const selectedCode = row.selected_vehicle_code === null || row.selected_vehicle_code === undefined ? null : Number(row.selected_vehicle_code);
    const selectedVehicle = selectedGame && selectedCode !== null ? carByCode(selectedCode, selectedGame) ?? null : null;
    const safeDescription = analysisVersion >= 3
      ? safeFleetImageDescription({ description, brandName, fallbackName: vehicleName, modelName, modelConfidence, modelEvidence, subjectType, selectedModel: selectedVehicle?.name })
      : (brandName ? `${brandName} vehicle; model unconfirmed.` : "");
    const safeDesignNotes = analysisVersion >= 3
      ? safeFleetImageDescription({ description: designNotes, brandName, fallbackName: vehicleName, modelName, modelConfidence, modelEvidence, subjectType, selectedModel: selectedVehicle?.name })
      : "";
    return {
      imageId: Number(row.image_id),
      accountId: Number(row.account_id),
      accountLabel: String(row.email),
      game: String(row.game),
      vehicleName: safeFleetVehicleLabel({ brandName, modelName, modelConfidence, modelEvidence, subjectType, fallbackName: vehicleName, selectedModel: selectedVehicle?.name }),
      brandName,
      modelName,
      modelConfidence,
      modelEvidence,
      subjectType,
      selectedVehicle: selectedVehicle ? { code: selectedVehicle.code, game: selectedVehicle.game, name: selectedVehicle.name } : null,
      analysisVersion,
      displayDescription: analysisVersion >= 3 ? safeDescription : "This older photo description is being refreshed. The model is unconfirmed until the updated analysis is ready.",
      description: safeDescription,
      designNotes: safeDesignNotes,
      confidence: row.confidence === null ? null : Number(row.confidence),
      imageUrl: fleetImageDisplayUrl(Number(row.account_id), String(row.image_url ?? "")),
    };
  });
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
  excludedImageIds: number[] = [],
): Promise<{ answer: string; imageIds: number[]; accountIds: number[]; partialImageIds?: number[]; hasMore?: boolean }> {
  if (!accounts.length) {
    return { answer: "I can't see any Fleet Ledger accounts for this signed-in profile yet. Check that you're in the right account, then try again.", imageIds: [], accountIds: [] };
  }
  if (isFleetPhotoSearchContinuation(question)) {
    return { answer: "Tell me what item, vehicle, or detail to search for first, and I can look for another photo after that.", imageIds: [], accountIds: [] };
  }
  const excluded = new Set(excludedImageIds.filter((id) => Number.isSafeInteger(id) && id > 0));
  const searchableMatches = matches.filter((match) => !excluded.has(match.imageId));
  const searchLimit = Math.max(8, searchableMatches.length);
  const strictBadgeQuery = isFleetBadgeCloseupQuery(question);
  const rankedPartialHits = matchFleetImageDescriptions(question, searchableMatches, searchLimit);
  const partialDescriptionHits = strictBadgeQuery ? filterFleetBadgeCloseupHits(rankedPartialHits) : rankedPartialHits;
  if (isFleetPhotoLookupIntent(question) || isFleetPhotoLookup(question, partialDescriptionHits)) {
    const exactDescriptionHits = matchFleetImageDescriptions(question, searchableMatches, searchLimit, true);
    const descriptionHits = strictBadgeQuery ? filterFleetBadgeCloseupHits(exactDescriptionHits) : exactDescriptionHits;
    if (descriptionHits.length) {
      const topHits = topFleetPhotoMatches(descriptionHits, descriptionHits.length, true);
      const matchedImages = topHits.map((hit) => hit.record);
      return {
        answer: `I found ${matchedImages.length} matching photo${matchedImages.length === 1 ? "" : "s"} across your accounts. Here${matchedImages.length === 1 ? " it is" : " they are"}:`,
        imageIds: matchedImages.map((image) => image.imageId),
        accountIds: [...new Set(matchedImages.map((image) => image.accountId))],
        hasMore: descriptionHits.length > matchedImages.length,
      };
    }

    const termCount = fleetImageQueryTermCount(question);
    const anchorTerms = fleetImageAnchorTerms(question);
    // Photo descriptions can reliably identify the vehicle make while missing
    // a small visual-detail word such as "badge" or "emblem". Keep brand/model
    // anchors mandatory, but allow those photos through as explicitly uncertain
    // candidates so the user can verify the detail in the preview.
    const visualDetailTerms = new Set(["badge", "emblem", "logo", "insignia"]);
    const queryTerms = question.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const hasVisualDetailCue = queryTerms.some((term) => visualDetailTerms.has(term.replace(/s$/, "")));
    const minimumMatchedTerms = hasVisualDetailCue && anchorTerms.length
      ? Math.max(1, termCount - [...visualDetailTerms].filter((term) => queryTerms.some((word) => word.replace(/s$/, "") === term)).length)
      : Math.max(1, Math.ceil(termCount * 0.6));
    const eligibleHits = partialDescriptionHits.filter((hit) =>
      hit.matchedTerms.length >= minimumMatchedTerms
      && anchorTerms.every((term) => hit.matchedTerms.includes(term)));
    const bestCoverage = Math.max(0, ...eligibleHits.map((hit) => hit.matchedTerms.length));
    const bestScore = Math.max(0, ...eligibleHits.map((hit) => hit.score));
    const possibleHits = eligibleHits.filter((hit) =>
      hit.matchedTerms.length >= bestCoverage - 1 && hit.score >= bestScore * 0.7);
    if (possibleHits.length) {
      const topHits = topFleetPhotoMatches(possibleHits, possibleHits.length, true);
      const possibleImages = topHits.map((hit) => hit.record);
      const partialImageIds = possibleImages.map((image) => image.imageId);
      return {
        answer: "These are the closest photos I found, but I couldn't confirm every detail. Could one be right?",
        imageIds: partialImageIds,
        partialImageIds,
        accountIds: [...new Set(possibleImages.map((image) => image.accountId))],
        hasMore: possibleHits.length > possibleImages.length,
      };
    }

    return {
      answer: excluded.size
        ? "I couldn't find another photo matching that description. Try a different detail or start a new search."
        : "I couldn't find an indexed photo matching that description yet. Try one or two distinctive details, or a different spelling.",
      imageIds: [],
      accountIds: [],
    };
  }

  const selectedImages = relevantImageRecords(question, searchableMatches);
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
