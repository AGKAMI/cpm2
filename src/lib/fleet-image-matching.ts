export type FleetImageSearchRecord = {
  imageId: number;
  accountId: number;
  accountLabel: string;
  game: string;
  vehicleName: string;
  description: string;
  designNotes: string;
  confidence: number | null;
};

export type FleetImageSearchHit = {
  record: FleetImageSearchRecord;
  score: number;
  matchedTerms: string[];
};

const STOP_WORDS = new Set([
  "a", "about", "all", "an", "am", "and", "any", "are", "at", "account", "accounts", "car", "cars", "can", "design", "designs", "did", "do", "does", "find", "for", "give", "got", "has", "have", "i", "if", "im", "image", "images", "in", "is", "it", "know", "look", "looking", "me", "my", "of", "on", "one", "photo", "photos", "picture", "pictures", "please", "search", "searching", "see", "show", "style", "styles", "tell", "that", "the", "there", "this", "to", "trying", "upload", "uploaded", "vehicle", "vehicles", "want", "was", "what", "whats", "where", "which", "who", "with", "you", "your",
]);

// Expand everyday wording into terms commonly used in saved photo descriptions.
// These are search aliases only; they do not alter or invent the description.
const SEARCH_ALIASES: Record<string, string[]> = {
  boot: ["trunk"],
  bonnet: ["hood"],
  trunk: ["boot"],
  hood: ["bonnet"],
  wing: ["spoiler"],
  spoiler: ["wing"],
  rim: ["wheel", "wheels"],
  rims: ["wheel", "wheels"],
  wheels: ["wheel", "rim", "rims"],
  wheel: ["wheels", "rims"],
  plate: ["registration", "license", "licence"],
  registration: ["plate", "license", "licence"],
  license: ["plate", "registration"],
  licence: ["plate", "registration"],
  roofbox: ["roof", "box", "cargo"],
  roof: ["roofbox", "cargo", "box"],
  lowered: ["lower", "stance"],
  low: ["lowered", "stance"],
  stance: ["lowered", "low"],
  purple: ["violet"],
  violet: ["purple"],
  gray: ["grey"],
  grey: ["gray"],
  silver: ["chrome", "metallic"],
  chrome: ["silver"],
  challenger: ["dodge"],
  chevy: ["chevrolet"],
  chevrolet: ["chevy"],
  "300c": ["chrysler", "chrysler 300c"],
  chrysler: ["300c"],
  bmw: ["beemer"],
  beemer: ["bmw"],
  bag: ["handbag", "purse", "satchel", "backpack"],
  handbag: ["bag", "purse", "satchel"],
  purse: ["bag", "handbag", "satchel"],
  satchel: ["bag", "handbag", "purse"],
  backpack: ["bag", "rucksack"],
  rucksack: ["backpack", "bag"],
  volkswagen: ["vw", "vws"],
  vw: ["volkswagen", "vws"],
  vws: ["vw", "volkswagen"],
  badge: ["emblem", "logo", "insignia", "roundel"],
  emblem: ["badge", "logo", "insignia", "roundel"],
  logo: ["badge", "emblem", "insignia", "roundel"],
  insignia: ["badge", "emblem", "logo", "roundel"],
  roundel: ["badge", "emblem", "logo", "insignia"],
};

const NEGATION_WORDS = new Set(["avoid", "except", "minus", "no", "not", "without"]);
const VEHICLE_ANCHORS = new Set([
  ...["acura", "alfa", "aston", "audi", "bentley", "bmw", "bugatti", "buick", "cadillac", "chevrolet", "chevy", "chrysler", "dodge", "ferrari", "fiat", "ford", "gmc", "honda", "hyundai", "infiniti", "jaguar", "jeep", "kia", "lamborghini", "landrover", "lexus", "lincoln", "lotus", "maserati", "mazda", "mclaren", "mercedes", "benz", "mini", "mitsubishi", "nissan", "opel", "pagani", "peugeot", "porsche", "ram", "renault", "rollsroyce", "subaru", "suzuki", "tesla", "toyota", "volkswagen", "vw", "vws", "volvo", "amg", "denali", "demon", "hellcat", "srt", "gti", "gtr", "type", "ralliart", "sti", "hd"].flatMap((anchor) => words(anchor)),
]);
function fold(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("en")
    .replace(/[’']/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function extractFleetVehicleBrand(value: string): string {
  const text = fold(value);
  const known: Array<[string, string]> = [
    ["mercedes benz", "Mercedes-Benz"], ["mercedes", "Mercedes-Benz"], ["benz", "Mercedes-Benz"],
    ["chevrolet", "Chevrolet"], ["chevy", "Chevrolet"],
    ["volkswagen", "Volkswagen"], ["vw", "Volkswagen"],
    ["land rover", "Land Rover"], ["landrover", "Land Rover"],
    ["rolls royce", "Rolls-Royce"], ["rollsroyce", "Rolls-Royce"],
    ["alfa romeo", "Alfa Romeo"], ["alfa", "Alfa Romeo"],
    ...["Acura", "Audi", "BMW", "Bentley", "Bugatti", "Buick", "Cadillac", "Chrysler", "Dodge", "Ferrari", "Fiat", "Ford", "GMC", "Honda", "Hyundai", "Infiniti", "Jaguar", "Jeep", "Kia", "Lamborghini", "Lexus", "Lincoln", "Lotus", "Maserati", "Mazda", "McLaren", "MINI", "Mitsubishi", "Nissan", "Opel", "Pagani", "Peugeot", "Porsche", "Ram", "Renault", "Subaru", "Suzuki", "Tesla", "Toyota", "Volvo"].map((brand) => [brand.toLowerCase(), brand] as [string, string]),
  ];
  const padded = ` ${text} `;
  return known.find(([alias]) => padded.includes(` ${alias} `))?.[1] ?? "";
}

export function safeFleetVehicleLabel(input: {
  brandName: string;
  modelName: string;
  modelConfidence: number | null;
  modelEvidence: string;
  subjectType: string;
  fallbackName: string;
  selectedModel?: string;
}): string {
  if (input.selectedModel) return input.selectedModel;
  const brand = input.brandName || extractFleetVehicleBrand(input.fallbackName);
  const modelIsSupported = input.subjectType === "vehicle"
    && input.modelName.trim()
    && (input.modelConfidence ?? 0) >= 0.92
    // A make emblem is not model evidence. Only accept an explicitly readable
    // model-specific badge or a distinctive model supported by the full body.
    && ["readable_model_badge", "distinctive_full_body"].includes(input.modelEvidence);
  if (modelIsSupported) return `${brand ? `${brand} ` : ""}${input.modelName.trim()}`;
  if (brand || input.subjectType === "vehicle" || /\b(?:car|truck|van|sedan|coupe|suv|vehicle|hatchback|pickup)\b/i.test(input.fallbackName)) {
    return `${brand || "Vehicle"} · model unconfirmed`;
  }
  return input.fallbackName.trim() || "Unknown item";
}

function words(value: string): string[] {
  const tokens = fold(value).split(" ").filter(Boolean).map((word) => {
    if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
    if (word.length > 4 && /(?:ches|shes|xes|zes|sses|oes)$/.test(word)) return word.slice(0, -2);
    if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
    return word;
  });
  const expanded = [...tokens];
  for (let index = 0; index < tokens.length - 1; index++) {
    const left = tokens[index]!;
    const right = tokens[index + 1]!;
    if ((/^\d+$/.test(left) && /^[a-z]$/.test(right)) || (/^[a-z]$/.test(left) && /^\d+$/.test(right)) || (/^[a-z]$/.test(left) && /^[a-z]$/.test(right))) {
      expanded.push(`${left}${right}`);
    }
  }
  return [...new Set(expanded)];
}

function queryTerms(question: string): { positive: string[]; negative: string[] } {
  const normalized = words(question);
  const positive: string[] = [];
  const negative: string[] = [];
  let negateNext = false;

  for (const word of normalized) {
    if (NEGATION_WORDS.has(word)) {
      negateNext = true;
      continue;
    }
    if (word.length < 2 || STOP_WORDS.has(word)) continue;
    const destination = negateNext ? negative : positive;
    if (!destination.includes(word)) destination.push(word);
    negateNext = false;
  }
  return { positive, negative };
}

export function fleetImageQueryTermCount(question: string): number {
  return queryTerms(question).positive.length;
}

/** Badge/emblem searches only return records explicitly describing a tight badge detail. */
export function isFleetBadgeCloseupQuery(question: string): boolean {
  return queryTerms(question).positive.some((term) => ["badge", "emblem", "logo", "insignia", "roundel"].includes(term));
}

export function filterFleetBadgeCloseupHits(hits: FleetImageSearchHit[]): FleetImageSearchHit[] {
  const closeupCue = /\b(?:close[ -]?up|macro|tight crop|cropped detail|badge[- ]only|emblem[- ]only|isolated badge|isolated emblem|detail shot)\b/i;
  const fullVehicleCue = /\b(?:full[ -]?(?:body|car|vehicle)|entire (?:car|vehicle)|wide shot|side profile|three[ -]?quarter view|parked (?:car|vehicle)|whole (?:car|vehicle))\b/i;
  return hits.filter(({ record }) => {
    const subject = `${record.vehicleName} ${record.description} ${record.designNotes}`;
    const positiveSubject = subject.replace(/\b(?:no|not|without)\s+(?:the\s+)?full[ -]?(?:body|car|vehicle)\b/gi, "");
    return closeupCue.test(positiveSubject)
      && /\b(?:badge|emblem|logo|insignia|roundel)\b/i.test(positiveSubject)
      && !fullVehicleCue.test(positiveSubject);
  });
}

/** Brand, model-code, and trim terms are required even in a possible-match result. */
export function fleetImageAnchorTerms(question: string): string[] {
  const terms = queryTerms(question).positive;
  const isAnchor = (term: string) => VEHICLE_ANCHORS.has(term) || /^(?=.*\d)[a-z0-9]+$/i.test(term);
  const direct = [...new Set(terms.filter(isAnchor))];
  if (direct.length) return direct;
  const expanded = terms.flatMap((term) => searchAliasesForTerm(term).flatMap((alias) => words(alias)));
  return [...new Set(expanded.filter(isAnchor))];
}

/** Split a comma-separated request into the independent vehicle targets the user listed. */
export function splitFleetPhotoSearchTargets(question: string): string[] {
  const withoutLeadIn = question.trim().replace(/^(?:(?:i(?:'|’)m|i am)\s+)?(?:looking for|search(?:ing)? for|find|show me)\s+/i, "");
  const targets = withoutLeadIn.split(/[,;\n]+/).map((target) => target.trim()).filter(Boolean);
  return targets.length > 1 ? targets : [];
}

/** Treat slash-separated model names as alternatives, not simultaneous requirements. */
export function expandFleetPhotoTargetAlternatives(target: string): string[] {
  const alternatives = target.split("/").map((part) => part.trim()).filter(Boolean);
  if (alternatives.length < 2) return [target.trim()];
  const firstWords = alternatives[0]!.split(/\s+/).filter(Boolean);
  const prefix = firstWords.length > 1 ? firstWords.slice(0, -1).join(" ") : "";
  return alternatives.map((alternative, index) => {
    if (index === 0 || !prefix) return alternative;
    return `${prefix} ${alternative}`;
  });
}

/** Detect short conversational feedback that means continue the previous photo search. */
export function isFleetPhotoSearchContinuation(question: string): boolean {
  if (/^[.!?…]{2,}$/.test(question.trim())) return true;
  const text = fold(question);
  return /^(?:nope|nah|no thanks|not that|not this|the last one|last one|another(?: one)?|next|different(?: one)?|one more|show me another|try another)\b/.test(text)
    || /^(?:no|nope|nah)$/.test(text);
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function candidateWords(record: FleetImageSearchRecord): { all: Set<string>; name: Set<string>; notes: Set<string>; description: Set<string> } {
  const name = new Set(words(record.vehicleName));
  const notes = new Set(words(record.designNotes));
  const description = new Set(words(record.description));
  return { all: new Set([...name, ...notes, ...description]), name, notes, description };
}

function searchAliasesForTerm(term: string): string[] {
  const direct = SEARCH_ALIASES[term];
  if (direct) return direct;
  const closeAlias = Object.keys(SEARCH_ALIASES).find((alias) => editDistanceAtMostOne(term, alias));
  return closeAlias ? SEARCH_ALIASES[closeAlias] ?? [] : [];
}

function termMatches(term: string, corpus: Set<string>): boolean {
  if (corpus.has(term)) return true;
  const aliases = searchAliasesForTerm(term);
  if (aliases.some((alias) => words(alias).some((word) => corpus.has(word)))) return true;
  return [...corpus].some((word) => editDistanceAtMostOne(term, word));
}

/**
 * Search saved, already-analysed text. This never fetches or re-processes an image.
 * Whole-word matching avoids accidental hits such as `ham` inside `Challenger`;
 * a small typo tolerance and conservative aliases help natural follow-up queries.
 */
export function matchFleetImageDescriptions(
  question: string,
  records: FleetImageSearchRecord[],
  limit = 8,
  requireAllTerms = false,
): FleetImageSearchHit[] {
  const { positive, negative } = queryTerms(question);
  if (!positive.length || !Number.isFinite(limit) || limit < 1) return [];

  const ranked = records.map((record) => {
    const corpus = candidateWords(record);
    const matchedTerms: string[] = [];
    let score = 0;
    for (const term of positive) {
      const inName = termMatches(term, corpus.name);
      const inNotes = termMatches(term, corpus.notes);
      const inDescription = termMatches(term, corpus.description);
      if (!inName && !inNotes && !inDescription) continue;
      matchedTerms.push(term);
      score += inName ? 6 : inNotes ? 4 : 2;
    }
    // Do not return a candidate that contradicts an explicit exclusion.
    if (negative.some((term) => termMatches(term, corpus.all))) score = 0;
    return { record, score, matchedTerms };
  });

  return ranked
    .filter((hit) => hit.score > 0 && (!requireAllTerms || hit.matchedTerms.length === positive.length))
    .sort((a, b) => b.score - a.score
      || (b.record.confidence ?? -1) - (a.record.confidence ?? -1)
      || a.record.imageId - b.record.imageId)
    .slice(0, Math.floor(limit));
}

/** Turn old gallery URLs into the authenticated durable image-serving route. */
export function fleetImageDisplayUrl(accountId: number, rawUrl: string): string {
  const value = rawUrl.trim();
  if (!Number.isInteger(accountId) || accountId <= 0 || !value || value.startsWith("//")) return "";
  let parsed: URL;
  try {
    parsed = new URL(value, "https://fleet.invalid");
  } catch {
    return "";
  }
  const filename = parsed.pathname.split("/").filter(Boolean).at(-1) ?? "";
  const internalPath = /^\/uploads\/fleet\//i.test(parsed.pathname) || /^\/api\/accounts\/\d+\/images\//i.test(parsed.pathname);
  const internal = internalPath && (value.startsWith("/") || /^https?:\/\//i.test(value));
  if (internal && /^[\w.-]{1,200}\.(?:png|jpe?g|gif|webp)$/i.test(filename)) {
    return `/api/accounts/${accountId}/images/${encodeURIComponent(filename)}`;
  }
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  return "";
}

/** Identify explicit photo/vehicle lookups even when there are zero text hits. */
export function isFleetPhotoLookupIntent(question: string): boolean {
  const text = fold(question);
  if (/\b(?:balance|cash|coin|slot|account note|garage summary|how many cars|car count)\b/.test(text)) return false;
  return /\b(?:photo|picture|image|one with|one that|one in|which one|the one|find|search|show|looking for|match|matching|where is|where are|do i have|do you have|does my|which account has|any of my)\b/.test(text)
    || /\b(?:car|vehicle|truck|van|sedan|bike|bag|backpack|purse|handbag|shoe|shoes|jacket|shirt|dress|watch|phone|hat|cap|animal|dog|cat|item|thing)\b/.test(text)
    || /\b(?:[a-z]{2,}\s?\d{1,4}[a-z]?|\d{2,4}[a-z]{1,3})\b/i.test(text)
    || fleetImageAnchorTerms(question).length > 0;
}

/** Identify a likely description lookup from the question plus any partial text hit. */
export function isFleetPhotoLookup(question: string, hits: FleetImageSearchHit[]): boolean {
  if (!hits.length) return false;
  const text = fold(question);
  if (/\b(?:balance|cash|coin|slot|account note|garage summary|how many cars|car count)\b/.test(text)) return false;
  return isFleetPhotoLookupIntent(question)
    || queryTerms(question).positive.some((term) => term.length >= 4 && hits[0]!.matchedTerms.includes(term));
}

/** Keep a deterministic best-score tie for exploratory matches, or all verified exact matches. */
export function topFleetPhotoMatches(hits: FleetImageSearchHit[], limit = 8, includeAllRanked = false): FleetImageSearchHit[] {
  if (!Number.isFinite(limit) || limit < 1 || !hits.length) return [];
  const ranked = includeAllRanked ? hits : hits.filter((hit) => hit.score === hits[0]!.score);
  return ranked.slice(0, Math.floor(limit));
}
