/**
 * FLEET LEDGER — dual-model cross-check.
 *
 * Load division by DIFFICULTY, not round-robin (KAMI 2026-12-17): nemotron
 * classifies every upload; Gemini weighs in only where errors actually happen.
 * Steady state ≈ 1 call/image; the second call fires on:
 *
 *   - brand-new catalog models (link.created) — never-seen cars are where the
 *     catalog forks itself, so the second opinion is cheapest insurance;
 *   - named liveries (DEMON / LIBERTY WALK...) — the exact failure class that
 *     produced the "white demon Chrysler → Dodge" misread;
 *   - HD-badge yes-calls (subjective judgement, no ground truth to catch it);
 *   - UNKNOWN / brand-less reads and ambiguous OTHER colours;
 *   - multi-car shots (the hero pick is genuinely uncertain).
 *
 * Agreement rules: brand must match; model must be the same entry after
 * normalization (equality or family containment, never cross-protected-trim);
 * colour must normalize to the same palette base; UNKNOWN-vs-anything on the
 * subjective fields (stance/badge) does not count as a conflict — only
 * yes-vs-no contradictions do.
 *
 * On CONFLICT: the nemotron read stays canonical (dialect continuity with the
 * 1,054-row backlog), Gemini's read is stored in second_opinion_json, and the
 * row is marked cross_check='conflict' for the inline review queue.
 */

import { normalizeName, normalizeColour, normalizeHdBadge } from "@/lib/fleet-catalog";
import type { LinkResult } from "@/lib/fleet-catalog";

export type Read = {
  vehicleName: string;
  brand: string;
  bodyType: string;
  colour: string;
  livery: string;
  hdBadge: string;
  stance: string;
  description: string;
};

const PROTECTED_TRIMS = ["DEMON", "HELLCAT", "GT500", "SCAT PACK", "WIDEBODY", "LIBERTY WALK", "REDEYE"];

/** Named designs are subjective reads — the misread class. Worth a 2nd look. */
export function hasNamedLivery(read: Read): boolean {
  const l = normalizeName(read.livery);
  return Boolean(l) && l !== "NONE";
}

export function looksMultiCar(read: Read): boolean {
  return /\b(two|both|multiple|pair of)\s+(cars|vehicles)\b/i.test(read.description);
}

/** Does this primary read deserve a Gemini second opinion before it is trusted? */
export function needsSecondOpinion(read: Read, link: LinkResult | null): boolean {
  if (!read.vehicleName || read.vehicleName === "UNKNOWN") return true;
  if (!normalizeName(read.brand)) return true;
  if (link?.created) return true; // brand-new model entering the catalog
  if (hasNamedLivery(read)) return true;
  if (normalizeHdBadge(read.hdBadge) === "yes") return true; // subjective, no ground truth
  if (normalizeColour(read.colour) === "OTHER") return true; // unpaintable read
  if (looksMultiCar(read)) return true;
  return false;
}

function sameModel(a: string, b: string): boolean {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // family containment either direction, never across a protected trim:
  // "CHRYSLER 300C" vs "CHRYSLER 300C SRT8" agree; "...SRT8" vs "...DEMON" do not.
  const longer = na.length >= nb.length ? na : nb;
  const shorter = na.length >= nb.length ? nb : na;
  if (!longer.startsWith(shorter + " ")) return false;
  const extra = longer.slice(shorter.length).trim();
  return !PROTECTED_TRIMS.some((t) => extra.includes(t));
}

export type Comparison = { agree: boolean; reasons: string[] };

export function compareReads(primary: Read, second: Read): Comparison {
  const reasons: string[] = [];
  const pb = normalizeName(primary.brand);
  const sb = normalizeName(second.brand);
  if (pb && sb && pb !== sb) reasons.push(`brand: ${pb} vs ${sb}`);
  // An UNKNOWN primary against a confident secondary is itself a conflict
  // signal worth review (one model saw nothing, the other saw a car).
  const pName = primary.vehicleName === "UNKNOWN" || !primary.vehicleName;
  const sName = second.vehicleName === "UNKNOWN" || !second.vehicleName;
  if (pName !== sName) reasons.push(`readability: '${primary.vehicleName}' vs '${second.vehicleName}'`);
  else if (!pName && !sameModel(primary.vehicleName, second.vehicleName)) {
    reasons.push(`model: ${normalizeName(primary.vehicleName)} vs ${normalizeName(second.vehicleName)}`);
  }
  const pc = normalizeColour(primary.colour);
  const sc = normalizeColour(second.colour);
  if (pc && sc && pc !== "UNKNOWN" && sc !== "UNKNOWN" && pc !== sc) {
    reasons.push(`colour: ${pc} vs ${sc}`);
  }
  const pl = normalizeName(primary.livery);
  const sl = normalizeName(second.livery);
  const lNone = (l: string) => !l || l === "NONE";
  if (!lNone(pl) && !lNone(sl) && pl !== sl && !pl.includes(sl) && !sl.includes(pl)) {
    reasons.push(`livery: ${pl} vs ${sl}`);
  }
  const pbd = normalizeHdBadge(primary.hdBadge);
  const sbd = normalizeHdBadge(second.hdBadge);
  // Only explicit yes-vs-no contradictions count ("" is a hedge, not an opinion)
  if (pbd && sbd && pbd !== sbd) reasons.push(`hd badge: ${pbd} vs ${sbd}`);
  return { agree: reasons.length === 0, reasons };
}

export function buildSecondOpinion(second: Read, comparison: Comparison, recordedAt: string): string {
  return JSON.stringify({ source: "gemini", read: second, comparison, recordedAt });
}