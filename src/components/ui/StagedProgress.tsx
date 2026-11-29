"use client";

/**
 * Staged progress — the "what is it doing right now" pattern AI apps
 * use instead of a bare spinner: each phase of a multi-step operation
 * is listed, spins while active, checks off when done, and an overall
 * bar (determinate when the caller can measure it, pulsing when it
 * can't) shows how far along things are.
 *
 * Purely presentational: the caller advances `current` at its real
 * async boundaries (compress -> upload -> save), so the narration is
 * always honest. Colours resolve through theme tokens (`--primary`
 * accent, ink/foreground ramps), so every Fleet palette/mode and the
 * VANTA gold identity restyle it for free.
 */

export interface StagedStep {
  label: string;
  detail?: string;
}

type StagedProgressProps = {
  steps: StagedStep[];
  /** Index of the running step. Steps before it render done; pass
   *  `steps.length` when every step has finished. */
  current: number;
  status?: "running" | "done" | "error";
  /** 0-100 for a measured bar; null/omitted renders an indeterminate pulse. */
  percent?: number | null;
  /** fleet = ink ramp (Fleet Ledger), vanta = foreground ramp (VANTA Garage). */
  variant?: "fleet" | "vanta";
  className?: string;
};

type StepState = "done" | "active" | "pending" | "error";

export function StagedProgress({
  steps,
  current,
  status = "running",
  percent = null,
  variant = "fleet",
  className = "",
}: StagedProgressProps) {
  const fleet = variant === "fleet";
  const tones = fleet
    ? {
        container: "panel rounded-[16px] px-4 py-3.5",
        label: "text-ink",
        pending: "text-ink-faint",
        detail: "text-ink-faint",
      }
    : {
        container: "panel rounded-[16px] border border-border px-4 py-3.5",
        label: "text-foreground",
        pending: "text-muted-foreground",
        detail: "text-muted-foreground",
      };

  const stateFor = (index: number): StepState => {
    if (status === "done" || current >= steps.length) return "done";
    if (index < current) return "done";
    if (index === current) return status === "error" ? "error" : "active";
    return "pending";
  };

  return (
    <div className={`${tones.container} ${className}`} role="status" aria-live="polite">
      <ol className="flex flex-col gap-2">
        {steps.map((step, index) => {
          const state = stateFor(index);
          return (
            <li key={`${step.label}-${index}`} className="flex items-start gap-2.5">
              <span className="mt-[1px] flex h-5 w-5 shrink-0 items-center justify-center">
                {state === "done" && (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </span>
                )}
                {state === "active" && (
                  <svg className="h-[18px] w-[18px] animate-spin text-primary" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" className="opacity-20" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                  </svg>
                )}
                {state === "pending" && (
                  <span className={`h-[18px] w-[18px] rounded-full border-2 border-current opacity-25 ${tones.pending}`} />
                )}
                {state === "error" && (
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-white">
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true">
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span
                  className={`text-[12px] leading-5 ${
                    state === "pending" ? tones.pending : state === "error" ? "text-destructive" : `font-medium ${tones.label}`
                  }`}
                >
                  {step.label}
                </span>
                {step.detail && state !== "pending" && (
                  <span className={`text-[11px] leading-4 ${tones.detail}`}>{step.detail}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex items-center gap-2.5">
        <div
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent === null ? undefined : Math.round(percent)}
          aria-label="Overall progress"
        >
          {percent === null ? (
            <div className="h-full w-2/5 animate-pulse rounded-full bg-primary" />
          ) : (
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
            />
          )}
        </div>
        {percent !== null && (
          <span className={`num text-[10px] ${tones.detail}`}>{Math.round(percent)}%</span>
        )}
      </div>
    </div>
  );
}
