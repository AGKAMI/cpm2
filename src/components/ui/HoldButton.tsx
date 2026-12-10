"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { holdProgress } from "@/lib/hold";

/**
 * A button that fires only after it has been held down for `durationMs`.
 * A white fill grows from the left edge while the press is held. Letting go
 * early, moving the pointer or finger outside the button, losing focus, or
 * disabling the button cancels the hold and the fill drains back.
 *
 * The fill animates only transform (scaleX) and opacity. With reduced motion
 * it does not move: it fades in over the same hold.
 * Works with mouse, touch, and keyboard (hold Space or Enter).
 */
export function HoldButton({
  onConfirm,
  durationMs = 1500,
  disabled = false,
  className = "",
  title,
  "aria-label": ariaLabel,
  children,
}: {
  onConfirm: () => void;
  durationMs?: number;
  disabled?: boolean;
  className?: string;
  title?: string;
  "aria-label"?: string;
  children: ReactNode;
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);
  const frame = useRef<number | null>(null);
  const startedAt = useRef(0);
  const fired = useRef(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef(onConfirm);

  useEffect(() => {
    confirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const cancel = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setHolding(false);
    setProgress(0);
  };

  // Disabling mid-hold must not leave a hold running.
  useEffect(() => {
    if (disabled) {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
      setHolding(false);
      setProgress(0);
    }
  }, [disabled]);

  const tick = (now: number) => {
    const p = holdProgress(startedAt.current, now, durationMs);
    if (p >= 1) {
      frame.current = null;
      setHolding(false);
      setProgress(1);
      // Fire once per press: the press must end before another can start.
      if (!fired.current) {
        fired.current = true;
        confirmRef.current();
      }
      return;
    }
    setProgress(p);
    frame.current = requestAnimationFrame(tick);
  };

  const start = () => {
    if (disabled || frame.current !== null || fired.current) return;
    startedAt.current = performance.now();
    setReduceMotion(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true);
    setHolding(true);
    setProgress(0);
    frame.current = requestAnimationFrame(tick);
  };

  const release = () => {
    fired.current = false;
    cancel();
  };

  // Touch input keeps the pointer captured to the button, so pointerleave may
  // never fire. Check the position on every move and cancel when it is outside.
  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (frame.current === null) return;
    const r = (buttonRef.current ?? e.currentTarget).getBoundingClientRect();
    const inside =
      e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) release();
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") release();
      }}
      onBlur={release}
      className={`relative isolate select-none touch-none overflow-hidden [-webkit-touch-callout:none] ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 -z-10 origin-left bg-white/35 ${
          holding ? "" : "transition-[transform,opacity] duration-200 ease-out"
        }`}
        style={
          reduceMotion
            ? { transform: "scaleX(1)", opacity: progress }
            : { transform: `scaleX(${progress})` }
        }
      />
      <span className="relative">{children}</span>
    </button>
  );
}
