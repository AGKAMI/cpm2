"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatPrice } from "@/lib/store/client";
import {
  ActivityModal,
  relativeActivityTime,
  type ActivityItem,
} from "@/components/ActivityModal";

/** Home-page live activity strip: today's verified purchases as a
 *  horizontally scrolling carousel under the wallet header. Tapping a
 *  purchase (or View all) opens the activity modal — never a page.
 *  Renders nothing until there is something to show.
 *
 *  Placement: this strip is ATTACHED to the shell's sticky header (the home
 *  page hands it to StoreShell as `headerStrip`), directly under the brand
 *  row — not a mid-page section. It therefore renders as one compact row:
 *  the Live label, the scrolling purchase cards, then View all. */
export function ActivityCarousel() {
  const [activities, setActivities] = useState<ActivityItem[]>([]);
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const handler = () => setReducedMotion(mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Gentle auto-advance; pauses on touch/hover, when the modal is open,
  // and for reduced-motion users.
  useEffect(() => {
    if (reducedMotion || paused || modalOpen || activities.length < 2) return;
    const t = setInterval(() => {
      const el = scrollRef.current;
      if (!el) return;
      if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 12) {
        el.scrollTo({ left: 0, behavior: "smooth" });
      } else {
        el.scrollBy({ left: 220, behavior: "smooth" });
      }
    }, 4000);
    return () => clearInterval(t);
  }, [reducedMotion, paused, modalOpen, activities.length]);

  if (activities.length === 0) return null;

  const scrollBy = (dir: 1 | -1) =>
    scrollRef.current?.scrollBy({ left: dir * 220, behavior: "smooth" });

  const openModal = (item: ActivityItem | null) => {
    setSelected(item);
    setModalOpen(true);
  };

  return (
    <section aria-label="Live activity" className="mt-3 border-t border-border pt-2.5">
      <div className="flex items-center gap-2 sm:gap-3">
        <h2 className="flex shrink-0 items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-foreground">
          <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ok opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-ok" />
          </span>
          Live activity
        </h2>

        <div
          ref={scrollRef}
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          className="flex min-w-0 flex-1 snap-x snap-mandatory gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {activities.map((item) => (
            <button
              key={`${item.createdAt}-${item.productName}-${item.customerName}`}
              type="button"
              onClick={() => openModal(item)}
              aria-haspopup="dialog"
              aria-label={`${item.customerName} bought ${item.productName}`}
              className="w-[212px] shrink-0 snap-start rounded-xl border border-border bg-secondary px-3 py-2 text-left transition-colors hover:border-primary"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="truncate text-[13px] font-semibold text-foreground">
                  {item.productName}
                </span>
                <span className="num shrink-0 text-xs font-bold text-primary">
                  {formatPrice(item.amountCents, item.currency)}
                </span>
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-ink-soft">
                {item.customerName} bought · {relativeActivityTime(item.createdAt)}
              </span>
            </button>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => scrollBy(-1)}
            aria-label="Scroll activity back"
            className="hidden h-8 w-8 place-items-center rounded-full border border-border bg-background text-ink-soft transition-colors hover:text-foreground sm:grid"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 19-7-7 7-7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => scrollBy(1)}
            aria-label="Scroll activity forward"
            className="hidden h-8 w-8 place-items-center rounded-full border border-border bg-background text-ink-soft transition-colors hover:text-foreground sm:grid"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </button>
          <button
            type="button"
            onClick={() => openModal(null)}
            aria-haspopup="dialog"
            className="rounded-full border border-border bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:border-primary"
          >
            View all
          </button>
        </div>
      </div>

      <ActivityModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        item={selected}
        activities={activities}
      />
    </section>
  );
}
