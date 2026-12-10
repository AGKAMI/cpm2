/**
 * How far a press-and-hold has filled, from 0 to 1. Pure so the timing rules
 * can be tested without a browser. A press that has not started (or whose
 * clock went backwards) reads as 0; a zero or invalid duration completes at once.
 */
export function holdProgress(startedAtMs: number, nowMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 1;
  if (!Number.isFinite(startedAtMs) || !Number.isFinite(nowMs)) return 0;
  const elapsed = nowMs - startedAtMs;
  if (elapsed <= 0) return 0;
  return Math.min(1, elapsed / durationMs);
}
