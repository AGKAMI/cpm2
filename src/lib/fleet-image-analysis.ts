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
  expandFleetPhotoTargetAlternatives,
  matchFleetImageDescriptions,
  splitFleetPhotoSearchTargets,
  topFleetPhotoMatches,
} from "./fleet-image-matching.ts";

export const FLEET_IMAGE_ANALYSIS_VERSION = 3;

import { getFleetDb } from "@/lib/db-turso";
import { ensureCatalogSchema, writeStructuredAnalysis, linkVehicle, normalizeName, normalizeHdBadge, type LinkResult } from "@/lib/fleet-catalog";
import { describeImageWithNvidia, nvidiaVisionKey, type NvidiaVisionResult } from "@/lib/fleet-vision-nvidia";
import { describeImageWithGemini, geminiVisionKey, type GeminiVisionResult } from "@/lib/fleet-vision-gemini";
import { needsSecondOpinion, compareReads, buildSecondOpinion } from "@/lib/fleet-crosscheck";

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
function removePhrase(text: string, phrase: string): string {
  const trimmed = phrase.trim();
  if (!trimmed) return text;
  const pattern = trimmed.split(/\s+/).map(escapeRegExp).join("[\\s-]+");
  return text.replace(new RegExp(`\\b${pattern}\\b`, "ig"), " ");
}

function tidySearchText(text: string): string {
  return text
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/([,;:])\s*([,;:])/g, "$1")
    .trim();
}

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
    // When the user re-labelled the photo to a different model than the AI guessed,
    // the stale model/brand wording still sits in the description and makes the photo
    // resurface under the OLD model in search. Strip those tokens from the search
    // corpus so it matches under the selected model only. (Option a.)
    const selectedName = selectedVehicle?.name ?? "";
    const selectedLower = selectedName.trim().toLowerCase();
    const brandLower = brandName.trim().toLowerCase();
    const sameBrandAsSelection = Boolean(brandLower) && selectedLower.startsWith(brandLower);
    const modelDiffers = Boolean(modelName.trim())
      && selectedName.trim() !== modelName.trim()
      && !selectedName.trim().startsWith(modelName.trim());
    const relabeled = Boolean(selectedVehicle)
      && (modelDiffers || (!modelName.trim() && Boolean(brandLower) && !sameBrandAsSelection));
    let searchDescription = safeDescription;
    let searchNotes = safeDesignNotes;
    if (relabeled) {
      const stale: string[] = [];
      if (modelDiffers) stale.push(modelName);
      if (brandLower && !sameBrandAsSelection) stale.push(brandName);
      for (const phrase of stale) {
        searchDescription = removePhrase(searchDescription, phrase);
        searchNotes = removePhrase(searchNotes, phrase);
      }
      searchDescription = tidySearchText(searchDescription);
      searchNotes = tidySearchText(searchNotes);
    }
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
      displayDescription: analysisVersion >= 3 ? searchDescription : "This older photo description is being refreshed. The model is unconfirmed until the updated analysis is ready.",
      description: searchDescription,
      designNotes: searchNotes,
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
  gameFilter: "all" | "cpm1" | "cpm2" = "all",
): Promise<{ answer: string; imageIds: number[]; accountIds: number[]; partialImageIds?: number[]; hasMore?: boolean }> {
  const scopedAccounts = gameFilter === "all" ? accounts : accounts.filter((account) => account.game.toLowerCase() === gameFilter);
  const scopedMatches = gameFilter === "all" ? matches : matches.filter((match) => match.game.toLowerCase() === gameFilter);
  if (!scopedAccounts.length) {
    const message = gameFilter === "all"
      ? "I can't see any Fleet Ledger accounts for this signed-in profile yet. Check that you're in the right account, then try again."
      : `I can't see any ${gameFilter.toUpperCase()} Fleet Ledger accounts for this signed-in profile yet.`;
    return { answer: message, imageIds: [], accountIds: [] };
  }
  if (isFleetPhotoSearchContinuation(question)) {
    return { answer: "Tell me what item, vehicle, or detail to search for first, and I can look for another photo after that.", imageIds: [], accountIds: [] };
  }
  const excluded = new Set(excludedImageIds.filter((id) => Number.isSafeInteger(id) && id > 0));
  const searchableMatches = scopedMatches.filter((match) => !excluded.has(match.imageId));
  const searchLimit = Math.max(8, searchableMatches.length);
  const strictBadgeQuery = isFleetBadgeCloseupQuery(question);
  const rankedPartialHits = matchFleetImageDescriptions(question, searchableMatches, searchLimit);
  const partialDescriptionHits = strictBadgeQuery ? filterFleetBadgeCloseupHits(rankedPartialHits) : rankedPartialHits;
  if (isFleetPhotoLookupIntent(question) || isFleetPhotoLookup(question, partialDescriptionHits)) {
    const targets = splitFleetPhotoSearchTargets(question);
    if (targets.length > 1) {
      const recordsById = new Map(searchableMatches.map((record) => [record.imageId, record]));
      const groupedMatches = new Map<number, FleetVehicleMatch>();
      let matchedTargets = 0;
      for (const target of targets) {
        let targetHasMatch = false;
        for (const alternative of expandFleetPhotoTargetAlternatives(target)) {
          const exactTargetHits = matchFleetImageDescriptions(alternative, searchableMatches, searchLimit, true);
          if (!exactTargetHits.length) continue;
          targetHasMatch = true;
          for (const hit of exactTargetHits) {
            const record = recordsById.get(hit.record.imageId);
            if (record) groupedMatches.set(record.imageId, record);
          }
        }
        if (targetHasMatch) matchedTargets++;
      }
      const grouped = [...groupedMatches.values()];
      if (grouped.length) {
        return {
          answer: matchedTargets === targets.length
            ? `I found exact indexed photo matches for all ${targets.length} requested vehicles.`
            : `I found exact indexed photo matches for ${matchedTargets} of ${targets.length} requested vehicles. I left out make-only guesses and unrelated cars for the others.`,
          imageIds: grouped.map((record) => record.imageId),
          accountIds: [...new Set(grouped.map((record) => record.accountId))],
        };
      }
      return {
        answer: "I couldn't find photos whose saved descriptions confirm any of those specific models. I didn't include make-only guesses or unrelated cars. Some older photo descriptions may still be refreshing; try again after they finish.",
        imageIds: [],
        accountIds: [],
      };
    }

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
  const safeAccounts = scopedAccounts.map(({ accountId, accountLabel, game, cash, coins, cars, baseSlots, extraSlots, notes, archived }) => ({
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
  const allowedAccounts = new Set(scopedAccounts.map((account) => account.accountId));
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
  await ensureCatalogSchema(db);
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
{"index": <the image's 1-based position>, "vehicle_name": "<exact in-game car name if readable (make + model), otherwise best guess>", "brand": "<make only, e.g. CHRYSLER>", "body_type": "<SEDAN|COUPE|CONVERTIBLE|PICKUP|SUV|HATCHBACK|WAGON|VAN|TRUCK|UNKNOWN>", "colour": "<one dominant colour: WHITE|BLACK|GREY|RED|BLUE|GREEN|YELLOW|ORANGE|PURPLE|PINK|BROWN|GOLD|SILVER|MULTI>", "livery": "<named custom design/decal if any, e.g. DEMON, SUBUWU, LIBERTY WALK, else NONE>", "hd_badge": "<HD|STOCK|NONE: HD = a realistic aftermarket badge/emblem render; STOCK = plain CPM badge; NONE = no badge visible>", "stance": "<LOWERED|WIDEBODY|LIFTED|OFFROAD|RACE|DRIFT|SHOW|STOCK|UNKNOWN: the build posture you can SEE>", "description": "<paint/livery: base color, decal/stripe/livery design name (e.g. demon more power), wheels, stance, body mods, anything visually distinctive, in <= 40 words>"}
Rules:
- JSON only, no markdown fences.
- The vehicle is the centred/hero car in the garage shot, not background traffic or UI.
- If an image shows no readable car, still answer: vehicle_name "UNKNOWN", description "no readable vehicle", brand "", body_type "UNKNOWN", colour "UNKNOWN", livery "NONE", hd_badge "NONE", stance "UNKNOWN".`;

type GeminiPart = { text?: string; inline_data?: { mime_type: string; data: string } };

type ParsedAnalysis = {
  index: number;
  vehicleName: string;
  description: string;
  brand: string;
  bodyType: string;
  colour: string;
  livery: string;
  hdBadge: string;
  stance: string;
};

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
  // Accept: a bare array, a {results|analyses} wrapper, or a SINGLE bare
  // object (single-image batches often answer with just the one object).
  let arr: unknown = Array.isArray(parsed)
    ? parsed
    : (parsed as Record<string, unknown>)?.results ??
      (parsed as Record<string, unknown>)?.analyses;
  if (!Array.isArray(arr)) {
    const o = parsed as Record<string, unknown> | null;
    if (o && typeof o === "object" && o.index !== undefined) arr = [o];
  }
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
      brand: String(o.brand ?? "").trim(),
      bodyType: String(o.body_type ?? o.bodyType ?? "").trim(),
      colour: String(o.colour ?? "").trim(),
      livery: String(o.livery ?? "").trim(),
      hdBadge: String(o.hd_badge ?? o.hdBadge ?? "").trim(),
      stance: String(o.stance ?? "").trim(),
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

  const usable: { image: UnanalyzedImage; base64: string }[] = [];
  const mimes: string[] = [];
  const errors: string[] = [];
  const db = await getFleetDb();

  const parts: GeminiPart[] = [{ text: PROMPT }];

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

  // DUAL-MODEL PATH (KAMI 2026-12-17): nemotron classifies every upload — it
  // labeled the whole 1,054-image backlog, so it is the reference dialect.
  // Gemini takes two jobs: FAILOVER when NVIDIA errors or rate-limits, and
  // SECOND OPINION on risky rows (new catalog models, named liveries, HD-badge
  // calls, UNKNOWNs — see fleet-crosscheck.ts). On disagreement the nemotron
  // read stays canonical, Gemini's read is stored, and the row is flagged
  // cross_check='conflict' for the inline review queue.
  if (nvidiaVisionKey()) {
    await ensureTable(db);
    let analyzed = 0;
    let failed = 0;
    for (let i = 0; i < usable.length; i++) {
      const { image, base64 } = usable[i];
      const mime = mimes[i] ?? "image/jpeg";
      const writeError = async (message: string): Promise<void> => {
        errors.push(`image ${image.imageId}: ${message}`);
        await db.execute({
          sql: `INSERT INTO fleet_image_analyses (image_id, account_id, user_id, status, error)
                VALUES (?1, ?2, ?3, 'error', ?4)
                ON CONFLICT(image_id) DO UPDATE SET status = 'error', error = excluded.error`,
          args: [image.imageId, image.accountId, image.userId, message.slice(0, 200)],
        }).catch(() => {});
      };

      let r: NvidiaVisionResult | null = null;
      let source: "nemotron" | "gemini" = "nemotron";
      try {
        r = await describeImageWithNvidia(base64, mime);
      } catch (nvidiaErr) {
        const nvidiaMsg = (nvidiaErr as Error).message.slice(0, 120);
        // FAILOVER: NVIDIA rate-limit / 5xx / timeout -> Gemini reads it now.
        if (geminiVisionKey()) {
          try {
            r = await describeImageWithGemini(base64, mime);
            source = "gemini";
          } catch (geminiErr) {
            await writeError(`nemotron: ${nvidiaMsg} | gemini failover: ${(geminiErr as Error).message.slice(0, 120)}`);
            failed++;
            continue;
          }
        } else {
          await writeError(`nemotron: ${nvidiaMsg}`);
          failed++;
          continue;
        }
      }

      // Catalog link first — "new model" is one of the risk triggers.
      const link: LinkResult | null = await linkVehicle(db, {
        imageId: image.imageId,
        vehicleName: r.vehicleName,
        bodyType: r.bodyType,
      }).catch(() => null);

      // SECOND OPINION: only on risky rows (and never when the primary IS
      // already Gemini — a failover read has no second model to disagree with).
      let crossCheck = source === "gemini" ? "single-gemini" : "single";
      let secondOpinionJson = "";
      if (source === "nemotron" && geminiVisionKey() && needsSecondOpinion(r, link)) {
        try {
          const g: GeminiVisionResult = await describeImageWithGemini(base64, mime);
          const comparison = compareReads(r, g);
          crossCheck = comparison.agree ? "agree" : "conflict";
          // Store BOTH sides on conflict so review sees the disagreement.
          secondOpinionJson = buildSecondOpinion(g, comparison, new Date().toISOString());
          if (!comparison.agree) {
            errors.push(`image ${image.imageId}: cross-check conflict (${comparison.reasons.join("; ")}) — nemotron read kept, queued for review`);
          }
        } catch {
          // A failing second opinion must never block the primary write.
        }
      }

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
        args: [image.imageId, image.accountId, image.userId, r.vehicleName, r.description],
      });
      await writeStructuredAnalysis(db, image.imageId, {
        brand: r.brand,
        bodyType: r.bodyType,
        colour: r.colour,
        livery: r.livery,
        hdBadge: r.hdBadge,
        stance: r.stance,
        vehicleName: r.vehicleName,
      }).catch(() => {});
      if (crossCheck !== "single" || secondOpinionJson) {
        await db.execute({
          sql: `UPDATE fleet_image_analyses SET cross_check = ?1, second_opinion_json = ?2 WHERE image_id = ?3`,
          args: [crossCheck, secondOpinionJson, image.imageId],
        }).catch(() => {});
      }
      analyzed++;
    }
    return { analyzed, failed, errors };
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
        // Structured fields + deterministic catalog link (brand/model/body/colour/livery/hd badge)
        await writeStructuredAnalysis(db, image.imageId, {
          brand: hit.brand,
          bodyType: hit.bodyType,
          colour: hit.colour,
          livery: hit.livery,
          hdBadge: hit.hdBadge,
          stance: hit.stance,
          vehicleName: hit.vehicleName,
        }).catch(() => {});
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
  // Structured category fields (KAMI's taxonomy) - populate the card chips
  // and drive the inline review queue.
  brand: string;
  bodyType: string;
  colour: string;
  livery: string;
  hdBadge: string;
  stance: string;
  catalogId: number | null;
  // Deterministic evidence for the top hit (the chat shows its thumbnail).
  evidenceImageId: number | null;
  evidenceImageUrl: string | null;
};

/** Category chips KAMI can pre-filter the ledger with (all optional). */
export type FleetFilters = {
  brands?: string[];
  bodyTypes?: string[];
  colours?: string[];
  hdBadge?: string | null;
  stances?: string[];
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
  const lower = question.toLowerCase();
  const words = lower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const expanded = new Set(words);
  // Edge case: "HD badge" is only 2 characters - the >=3 filter would drop
  // the single most searchable filter in the ledger. Keep it explicitly.
  if (/\bhd\b/.test(lower)) expanded.add("hd");
  for (const w of words) {
    for (const alt of ALIASES[w] ?? []) expanded.add(alt);
  }
  return [...expanded];
}

export async function askFleetQuestion(
  userId: number,
  question: string,
  filters: FleetFilters = {},
): Promise<{
  answer: string;
  vehicleName: string;
  matches: FleetAccountHit[];
  evidenceImageId: number | null;
  evidenceImageUrl: string | null;
  matchedCount: number;
}> {
  const db = await getFleetDb();
  await ensureTable(db);

  const keywords = extractKeywords(question);

  // Category chips can fire without any text (pure browse: "all white 300Cs").
  const brandList = (filters.brands ?? []).map((b) => normalizeName(b)).filter(Boolean);
  const bodyList = (filters.bodyTypes ?? []).map((b) => normalizeName(b)).filter(Boolean);
  const colourList = (filters.colours ?? []).map((c) => normalizeName(c)).filter(Boolean);
  const stanceList = (filters.stances ?? []).map((s) => normalizeName(s)).filter(Boolean);
  const badge = filters.hdBadge ? normalizeHdBadge(filters.hdBadge) : "";
  const hasFilters =
    brandList.length > 0 || bodyList.length > 0 || colourList.length > 0 ||
    stanceList.length > 0 || badge !== "";

  if (keywords.length === 0 && !hasFilters) {
    return {
      answer: "Give me a car name, colour, or livery to look for (e.g. white Chrysler demon).",
      vehicleName: "",
      matches: [],
      evidenceImageId: null,
      evidenceImageUrl: null,
      matchedCount: 0,
    };
  }

  // Numbered args are 1-BASED (libsql/SQLite): ?1 = userId, ?2..?N+1 = keywords,
  // filters continue after. (?0 is invalid SQLite and throws at execute.)
  let argIndex = 1 + keywords.length;
  const filterClauses: string[] = [];
  const filterArgs: Array<{ type: "text"; value: string }> = [];
  const addIn = (col: string, values: string[]): void => {
    if (values.length === 0) return;
    const marks: string[] = [];
    for (const v of values) {
      argIndex += 1;
      marks.push(`?${argIndex}`);
      filterArgs.push({ type: "text", value: v });
    }
    filterClauses.push(`(${col} IN (${marks.join(", ")}))`);
  };
  addIn("an.brand", brandList);
  addIn("an.body_type", bodyList);
  addIn("an.colour", colourList);
  addIn("an.stance", stanceList);
  if (badge) {
    // Legacy rows carry the prompt's raw vocabulary (HD / STOCK); rows written
    // after normalization carry yes / no. Accept both, never mix HD and STOCK.
    const badgeValues = badge === "yes" ? ["yes", "hd"] : ["no", "stock"];
    const marks: string[] = [];
    for (const v of badgeValues) {
      argIndex += 1;
      marks.push(`?${argIndex}`);
      filterArgs.push({ type: "text", value: v });
    }
    filterClauses.push(`(an.hd_badge IN (${marks.join(", ")}))`);
  }
  const filterSql = filterClauses.length > 0 ? `AND ${filterClauses.join(" AND ")}` : "";

  // Step 1 - SQL pre-filter across BOTH free text and the structured catalog
  // columns (brand / colour / livery / body_type / hd_badge). Only rows hitting
  // at least one keyword survive; exact structured hits outrank in scoring.
  const likeClauses = keywords
    .map((_, i) => `(an.vehicle_name LIKE ?${i + 2} OR an.description LIKE ?${i + 2}
        OR an.brand LIKE ?${i + 2} OR an.colour LIKE ?${i + 2}
        OR an.livery LIKE ?${i + 2} OR an.body_type LIKE ?${i + 2}
        OR an.hd_badge LIKE ?${i + 2} OR an.stance LIKE ?${i + 2})`)
    .join(" OR ");
  const keywordSql = likeClauses ? `AND (${likeClauses})` : "";
  const res = await db.execute({
    sql: `
      SELECT an.image_id, an.account_id, i.image_url, a.email, a.notes, a.game,
             an.vehicle_name, an.description, an.brand, an.body_type,
             an.colour, an.livery, an.hd_badge, an.stance, an.catalog_id
      FROM fleet_image_analyses an
      JOIN accounts a ON a.id = an.account_id
      JOIN fleet_account_images i ON i.id = an.image_id
      WHERE an.user_id = ?1 AND an.status = 'done'
        AND an.vehicle_name != 'UNKNOWN'
        ${keywordSql}
        ${filterSql}`,
    args: [
      { type: "integer", value: userId },
      ...keywords.map((k) => ({ type: "text", value: `%${k}%` })),
      ...filterArgs,
    ],
  });

  type Entry = {
    imageId: number;
    accountId: number;
    imageUrl: string;
    email: string;
    notes: string;
    game: string;
    vehicleName: string;
    description: string;
    brand: string;
    bodyType: string;
    colour: string;
    livery: string;
    hdBadge: string;
    stance: string;
    catalogId: number | null;
    score: number;
  };
  const entries: Entry[] = res.rows.map((r: unknown) => {
    const row = r as Record<string, unknown>;
    const name = String(row.vehicle_name ?? "").toLowerCase();
    const desc = String(row.description ?? "").toLowerCase();
    const brand = String(row.brand ?? "").toLowerCase();
    const colour = String(row.colour ?? "").toLowerCase();
    const livery = String(row.livery ?? "").toLowerCase();
    const body = String(row.body_type ?? "").toLowerCase();
    const badge = String(row.hd_badge ?? "").toLowerCase();
    const stance = String(row.stance ?? "").toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (brand === kw) score += 5;
      else if (brand.includes(kw)) score += 3;
      if (name.includes(kw)) score += 3;
      if (colour === kw) score += 2;
      if (livery === kw) score += 3;
      else if (livery.includes(kw) && livery !== "none") score += 2;
      if (body === kw) score += 2;
      if (badge === kw && kw !== "none") score += 2;
      if (stance === kw && stance !== "unknown") score += 2;
      else if (stance.includes(kw) && stance !== "unknown") score += 1;
      if (desc.includes(kw)) score += 1;
    }
    return {
      imageId: Number(row.image_id),
      accountId: Number(row.account_id),
      imageUrl: String(row.image_url ?? ""),
      email: String(row.email),
      notes: String(row.notes ?? ""),
      game: String(row.game ?? ""),
      vehicleName: String(row.vehicle_name ?? ""),
      description: String(row.description ?? ""),
      brand: String(row.brand ?? ""),
      bodyType: String(row.body_type ?? ""),
      colour: String(row.colour ?? ""),
      livery: String(row.livery ?? ""),
      hdBadge: String(row.hd_badge ?? ""),
      stance: String(row.stance ?? ""),
      catalogId: row.catalog_id == null ? null : Number(row.catalog_id),
      score,
    };
  });

  entries.sort((a, b) => b.score - a.score);
  const top = entries.slice(0, 8);
  // A filters-only browse has no keywords, so EVERY row scores 0 - the
  // score gate must not read that as "no match" (it discarded the whole
  // chip-browse path until 2026-12-16). Zero-score rows are still SQL hits.
  if (top.length === 0 || (top[0].score === 0 && keywords.length > 0)) {
    return {
      answer: `Nothing in the fleet ledger matches "${question}". Log the garage screen and it'll be searchable.`,
      vehicleName: "",
      matches: [],
      evidenceImageId: null,
      evidenceImageUrl: null,
      matchedCount: 0,
    };
  }

  // Step 2 - Gemini phrases the sentence from the SHORTLIST only.
  const chipLine = [
    brandList.length ? `brands ${brandList.join("/")}` : "",
    bodyList.length ? `body ${bodyList.join("/")}` : "",
    colourList.length ? `colour ${colourList.join("/")}` : "",
    stanceList.length ? `stance ${stanceList.join("/")}` : "",
    badge ? `hd badge ${badge}` : "",
  ].filter(Boolean).join(", ");
  const shortlist = top
    .map((e) => `- account ${e.accountId} (${e.email || "no email"}): ${e.vehicleName} - ${e.description}`)
    .join("\n");
  const prompt = `Fleet question: "${question || "(no text - category filter only)"}"${chipLine ? `\nActive category filters: ${chipLine}` : ""}

These are the only matching vehicles from KAMI's logged inventory:
${shortlist}

Write one short, direct sentence naming the vehicle that best answers the question and which account holds it (use the exact account number above). No markdown.`;

  const topAccount = top[0].accountId;
  let answerText = `${top[0].vehicleName} is in account ${topAccount}${top[0].email ? ` (${top[0].email})` : ""}.${top.length > 1 ? ` ${top.length} close matches in the ledger.` : ""}`;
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
        // GATE: the sentence must name the TOP SQL account. Measured failure
        // (2026-12-16): Gemini rephrased a "white demon Chrysler" query as
        // "Dodge Challenger in account 32" while the SQL top hit was the
        // Chrysler in account 73 - the salience bug in a new costume. A
        // sentence that re-points the account is worse than a boring
        // sentence, so it gets discarded, not displayed.
        if (text && new RegExp(`\\baccount\\s+#?${topAccount}\\b`).test(text)) {
          answerText = text;
        }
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
      brand: e.brand,
      bodyType: e.bodyType,
      colour: e.colour,
      livery: e.livery,
      hdBadge: e.hdBadge,
      stance: e.stance,
      catalogId: e.catalogId,
      evidenceImageId: e.imageId,
      evidenceImageUrl: e.imageUrl || null,
    });
  }

  return {
    answer: answerText,
    vehicleName: top[0].vehicleName,
    matches,
    // Evidence = top SQL hit's image, deterministic — not Gemini's guess.
    evidenceImageId: top[0].imageId,
    evidenceImageUrl: top[0].imageUrl || null,
    matchedCount: top.length,
  };
}
