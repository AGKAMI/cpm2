"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { formatPrice } from "@/lib/store/client";
import { Modal } from "@/components/ui/Modal";
import { Box } from "lucide-react";

export type ActivityItem = {
  customerName: string;
  productName: string;
  productId: number;
  amountCents: number;
  currency: string;
  createdAt: string;
};

/** Relative time like "2h ago", "45m ago", "1d ago". */
export function relativeActivityTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  const diffD = Math.floor(diffH / 24);
  return `${diffD}d ago`;
}

interface ActivityModalProps {
  open: boolean;
  onClose: () => void;
  /** The purchase tapped in the carousel, highlighted in the list. */
  item: ActivityItem | null;
  activities: ActivityItem[];
}

/** Today's purchases in a modal — opened from the home activity strip,
 *  never a separate page. Rows deep-link to the product. */
export function ActivityModal({ open, onClose, item, activities }: ActivityModalProps) {
  const [fresh, setFresh] = useState<ActivityItem[]>(activities);

  useEffect(() => {
    setFresh(activities);
  }, [activities]);

  // Refresh when opened so the list is live, not the strip's snapshot.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/store/activity", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { activities: ActivityItem[] };
        if (!cancelled) setFresh(data.activities ?? []);
      } catch {
        // Keep the strip's data.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open ]);

  const isSelected = (a: ActivityItem) =>
    !!item && a.createdAt === item.createdAt && a.productName === item.productName;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Today's activity"
      subtitle={`${fresh.length} purchase${fresh.length === 1 ? "" : "s"} today`}
      width="max-w-md"
    >
      {fresh.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-soft">
          No verified purchases yet today.
        </p>
      ) : (
        <ul className="space-y-3">
          {fresh.map((a) => {
            const row = (
              <>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-border bg-secondary text-primary">
                  <Box className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {a.productName}
                    </span>
                    <span className="num shrink-0 text-xs font-bold text-primary">
                      {formatPrice(a.amountCents, a.currency)}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-ink-soft">
                    {a.customerName} · {relativeActivityTime(a.createdAt)}
                  </span>
                </span>
              </>
            );
            const className = `flex items-center gap-3 rounded-2xl border p-3 transition-colors ${
              isSelected(a)
                ? "border-primary bg-secondary"
                : "border-border bg-background"
            }`;
            return (
              <li key={`${a.createdAt}-${a.productName}-${a.customerName}`}>
                {a.productId > 0 ? (
                  <Link
                    href={`/store/products/${a.productId}`}
                    onClick={onClose}
                    className={className}
                  >
                    {row}
                  </Link>
                ) : (
                  <div className={className}>{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
