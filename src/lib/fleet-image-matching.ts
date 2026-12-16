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
  "a", "about", "an", "am", "and", "are", "at", "car", "cars", "can", "do", "does", "find", "for", "give", "has", "have", "i", "im", "image", "images", "in", "is", "it", "look", "looking", "me", "my", "of", "on", "one", "photo", "photos", "picture", "pictures", "please", "search", "searching", "show", "that", "the", "there", "this", "to", "trying", "vehicle", "vehicles", "want", "was", "what", "which", "who", "with", "you", "your",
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
  "300c": ["chrysler", "chrysler 300c"],
  chrysler: ["300c"],
  bmw: ["beemer"],
  beemer: ["bmw"],
  volkswagen: ["vw"],
  vw: ["volkswagen"],
};

const NEGATION_WORDS = new Set(["avoid", "except", "minus", "no", "not", "without"]);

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

function words(value: string): string[] {
  const tokens = fold(value).split(" ").filter(Boolean).map((word) => {
    if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
    if (word.length > 4 && word.endsWith("es")) return word.slice(0, -2);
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

function termMatches(term: string, corpus: Set<string>): boolean {
  if (corpus.has(term)) return true;
  const aliases = SEARCH_ALIASES[term] ?? [];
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
  return /\b(?:car|vehicle|photo|picture|image|truck|van|sedan|bike|one with|one that|one in|which one|the one|find|show|looking for|match|matching)\b/.test(text);
}

/** Identify a likely description lookup from the question plus any partial text hit. */
export function isFleetPhotoLookup(question: string, hits: FleetImageSearchHit[]): boolean {
  if (!hits.length) return false;
  const text = fold(question);
  if (/\b(?:balance|cash|coin|slot|account note|garage summary|how many cars|car count)\b/.test(text)) return false;
  return isFleetPhotoLookupIntent(question)
    || queryTerms(question).positive.some((term) => term.length >= 4 && hits[0]!.matchedTerms.includes(term));
}

/** Select only the strongest tie group for a deterministic description lookup. */
export function topFleetPhotoMatches(hits: FleetImageSearchHit[], limit = 5): FleetImageSearchHit[] {
  if (!hits.length) return [];
  const topScore = hits[0]!.score;
  return hits.filter((hit) => hit.score === topScore).slice(0, limit);
}
