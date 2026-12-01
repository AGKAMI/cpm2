/**
 * VANTA GARAGE — date/time helpers for admin schedule fields.
 *
 * Pure conversions between the ISO strings the API/DB store and the
 * `YYYY-MM-DDTHH:mm` values an <input type="datetime-local"> understands.
 * Client-safe (no server deps): the admin forms import these directly.
 */

/** ISO (or null) → the local value a datetime-local input displays. */
export function toLocalInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A datetime-local value → ISO for the API. Empty/invalid reads as null
 *  (no schedule), never as a garbage string the date filters can't compare. */
export function fromLocalInputValue(value: string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

/** "Ends 25 Dec 2026, 20:00" style label for admin schedule summaries. */
export function formatScheduleDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type ScheduleState = "unscheduled" | "scheduled" | "live" | "expired";

/**
 * Where a start/end window sits right now. An unset end never expires; an
 * unset start is already started. Mirrors the SQL window in listPromotions /
 * listActiveProductPromotions so the admin label can't disagree with the
 * storefront about whether a promotion is running.
 */
export function scheduleState(
  startDate: string | null | undefined,
  endDate: string | null | undefined,
  now: Date = new Date(),
): ScheduleState {
  const start = startDate ? new Date(startDate).getTime() : null;
  const end = endDate ? new Date(endDate).getTime() : null;
  const t = now.getTime();
  if (end !== null && !Number.isNaN(end) && end < t) return "expired";
  if (start !== null && !Number.isNaN(start) && start > t) return "scheduled";
  if (start === null && end === null) return "unscheduled";
  return "live";
}
