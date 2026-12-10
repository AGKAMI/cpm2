"use client";

/**
 * Hold-to-delete: press and hold until the red fill sweeps left-to-right and
 * the action fires. Release early and the fill snaps back — an accidental tap
 * cannot delete anything. Built for the admin's "delete it anyway" path (a
 * product with orders attached, where the API's normal delete is refused).
 *
 * Motion rules (dev-ui): the fill is a transform (scaleX), not a width, so it
 * runs on the compositor; the button presses to 0.97 while held; the fill
 * springs back with the same easing forward and reverse.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const FILL_MS = 900;

export type HoldToDeleteButtonProps = {
  /** Accessible name and resting label. */
  label: string;
  /** Shown while holding, e.g. "Keep holding to delete…". */
  holdingLabel?: string;
  /** Fired once the hold completes. May be async; the button stays disabled
   *  until the consumer re-enables it (unmount on success is fine). */
  onComplete: () => void | Promise<void>;
  /** Optional short caption under the button, e.g. "Hold 1 second". */
  hint?: string;
  disabled?: boolean;
  className?: string;
};

export function HoldToDeleteButton({
  label,
  holdingLabel = "Keep holding…",
  onComplete,
  hint,
  disabled = false,
  className = "",
}: HoldToDeleteButtonProps) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [running, setRunning] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const firedRef = useRef(false);
  // Keep the latest callback without re-arming the hold mid-press.
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startedAtRef.current = 0;
    setHolding(false);
    setProgress(0);
  }, []);

  const fire = useCallback(async () => {
    if (firedRef.current) return;
    firedRef.current = true;
    setRunning(true);
    try {
      await completeRef.current();
    } finally {
      firedRef.current = false;
      setRunning(false);
      setProgress(0);
      setHolding(false);
    }
  }, []);

  const tick = useCallback(
    (now: number) => {
      if (startedAtRef.current === 0) return;
      const ratio = Math.min(1, (now - startedAtRef.current) / FILL_MS);
      setProgress(ratio);
      if (ratio >= 1) {
        rafRef.current = null;
        void fire();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    },
    [fire],
  );

  const start = useCallback(() => {
    if (disabled || running || rafRef.current !== null) return;
    setHolding(true);
    startedAtRef.current = performance.now();
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, running, tick]);

  // A hold that leaves the button (finger slides off) cancels, exactly like a
  // release — the fill only commits while the pointer is still down on it.
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault();
      start();
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        start();
      }
    },
    onKeyUp: stop,
    onBlur: stop,
  };

  useEffect(() => stop, [stop]);
  // Window blur (alt-tab mid-hold) must not complete a delete off-screen.
  useEffect(() => {
    const onHide = () => stop();
    window.addEventListener("blur", onHide);
    return () => window.removeEventListener("blur", onHide);
  }, [stop]);

  const pct = Math.round(progress * 100);

  return (
    <div className={cn("flex flex-col items-start gap-1.5", className)}>
      <button
        type="button"
        role="button"
        aria-label={`${label} (hold to confirm)`}
        aria-describedby={hint ? "hold-hint" : undefined}
        disabled={disabled || running}
        {...handlers}
        className={cn(
          "relative overflow-hidden select-none touch-none",
          "inline-flex h-10 items-center justify-center rounded-md px-4",
          "text-sm font-medium text-destructive-foreground",
          "border border-destructive bg-destructive cursor-pointer",
          "transition-transform duration-160 ease-out active:scale-[var(--scale-medium)]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          disabled || running ? "cursor-not-allowed opacity-60 pointer-events-none" : "",
        )}
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        {/* The fill: a transform-only sweep from the left edge. Solid
            destructive under a white sheen, so the leading edge reads as a
            wipe rather than a tint. Both layers animate transform only. */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 origin-left bg-destructive will-change-transform"
          style={{ transform: `scaleX(${progress})`, transition: holding ? "none" : "transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)" }}
        />
        {/* A brighter core so the leading edge reads as a wipe, not a tint. */}
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 origin-left bg-white/25 will-change-transform"
          style={{ transform: `scaleX(${Math.max(0, progress - 0.06)})`, transition: holding ? "none" : "transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1)" }}
        />
        <span className="relative z-10 flex items-center gap-2">
          {running ? "Deleting…" : holding ? holdingLabel : label}
          {holding && !running && (
            <span className="text-[11px] tabular-nums opacity-80" aria-hidden>
              {pct}%
            </span>
          )}
        </span>
      </button>
      <span aria-live="polite" className="sr-only">
        {holding ? `Hold in progress: ${pct}%` : ""}
      </span>
      {hint && (
        <p id="hold-hint" className="max-w-[30ch] text-[11px] leading-snug text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}