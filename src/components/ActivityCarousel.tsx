"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { formatPrice } from "@/lib/store/client";
import {
  ActivityModal,
  relativeActivityTime,
  type ActivityItem,
} from "@/components/ActivityModal";

/** Live activity ticker: today's verified purchases as a thin (36px),
 *  single-line marquee strip attached directly beneath the top header
 *  (the home page hands it to StoreShell as `headerStrip`). Entries read
 *  "● buyer bought PRODUCT for PRICE • 2h ago", separated by "|", and the
 *  track scrolls right-to-left in a seamless loop (the list is repeated
 *  to fill the width, then duplicated — see .activity-ticker-track in
 *  globals.css). Hover, touch and keyboard focus pause the scroll;
 *  tapping an entry opens the activity modal. Renders nothing until
 *  there is something to show.
 *
 *  The strip's surface and ink follow the live palette / cabin mode via
 *  theme tokens (secondary surface, ink ramp, ok-green live dot), so the
 *  ticker restyles like the rest of the store rather than staying a fixed band.
 *
 *  Pause wiring, learned the hard way: touch pause listens for
 *  pointerup AND pointercancel — a scroll gesture that starts on the
 *  strip makes the browser cancel the pointer, and without the cancel
 *  handler the strip stayed paused forever. There is deliberately no
 *  :focus-within or prefers-reduced-motion freeze: focus returning
 *  from the modal wedged the scroll the same way, and the strip is
 *  specified to loop continuously. */
export function ActivityCarousel() {
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [touchPaused, setTouchPaused] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/store/activity", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { activities: ActivityItem[] };
      setActivities(data.activities ?? []);
    } catch {
      // Non-fatal — the strip just stays as it was.
    }
  }, []);

  useEffect(() => {
    void load();
    // Live: re-check for new purchases every minute while on the page.
    const t = setInterval(() => void load(), 60_000);
    return () => clearInterval(t);
  }, [load]);

  // One loop unit: the day's purchases, repeated until the track is wide
  // enough to scroll without ever showing a gap. The unit is rendered
  // twice and the track animates -50%, so the loop point is invisible.
  const sequence = useMemo(() => {
    if (activities.length === 0) return [];
    const seq = [...activities];
    while (seq.length < 8) seq.push(...activities);
    return seq.slice(0, Math.max(8, activities.length));
  }, [activities]);

  if (activities.length === 0) return null;

  const paused = touchPaused || modalOpen;

  return (
    <>
      <div className="border-t border-border bg-secondary">
        <div
          aria-label="Live activity"
          data-paused={paused ? "true" : undefined}
          onPointerDown={() => setTouchPaused(true)}
          onPointerUp={() => setTouchPaused(false)}
          onPointerCancel={() => setTouchPaused(false)}
          onPointerLeave={() => setTouchPaused(false)}
          className="activity-ticker flex h-9 items-center overflow-hidden"
        >
          <div
            className="activity-ticker-track flex w-max items-center whitespace-nowrap"
            style={{
              animationDuration: `${Math.max(24, sequence.length * 8)}s`,
              animationPlayState: paused ? "paused" : undefined,
            }}
          >
            {[0, 1].map((copy) => (
              <div
                key={copy}
                aria-hidden={copy === 1 ? true : undefined}
                className="flex items-center"
              >
                {sequence.map((item, i) => (
                  <span
                    key={`${copy}-${i}-${item.createdAt}-${item.productName}`}
                    className="flex items-center"
                  >
                    <button
                      type="button"
                      tabIndex={copy === 1 ? -1 : undefined}
                      onClick={() => {
                        setSelected(item);
                        setModalOpen(true);
                      }}
                      aria-haspopup="dialog"
                      aria-label={`${item.customerName} bought ${item.productName}`}
                      className="flex items-center gap-1.5 whitespace-nowrap text-xs leading-none"
                    >
                      <span
                        aria-hidden="true"
                        className="relative flex h-1.5 w-1.5 shrink-0"
                      >
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-ok" />
                      </span>
                      <span className="text-ink-soft">
                        {item.customerName} bought
                      </span>
                      <span className="font-semibold text-foreground">
                        {item.productName}
                      </span>
                      <span className="text-ink-soft">for</span>
                      <span className="num font-semibold text-foreground">
                        {formatPrice(item.amountCents, item.currency)}
                      </span>
                      <span className="text-ink-faint">
                        • {relativeActivityTime(item.createdAt)}
                      </span>
                    </button>
                    <span aria-hidden="true" className="mx-3 text-ink-faint">
                      |
                    </span>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      <ActivityModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        item={selected}
        activities={activities}
      />
    </>
  );
}
