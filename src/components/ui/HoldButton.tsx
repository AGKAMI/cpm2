"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { holdProgress } from "@/lib/hold";

/**
 * A button that fires only after it has been held down for `durationMs`.
 * A white fill sweeps left to right while the press is held. Letting go early
 * (or dragging off the button, or losing focus) cancels and the fill drains
 * back. Works with mouse, touch, and keyboard (hold Space or Enter).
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
  const frame = useRef<number | null>(null);
  const startedAt = useRef(0);
  const fired = useRef(false);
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
    setHolding(true);
    setProgress(0);
    frame.current = requestAnimationFrame(tick);
  };

  const release = () => {
    fired.current = false;
    cancel();
  };

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      title={title}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        start();
      }}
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
        className={`pointer-events-none absolute inset-y-0 left-0 -z-10 bg-white/35 ${
          holding ? "" : "transition-[width] duration-200 ease-out"
        }`}
        style={{ width: `${progress * 100}%` }}
      />
      <span className="relative">{children}</span>
    </button>
  );
}
