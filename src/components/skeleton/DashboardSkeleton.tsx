"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

function OrderCardSkeleton() {
  return (
    <article className="panel mb-3 rounded-xl border border-border p-4" aria-hidden="true">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <SkeletonBlock width="110px" height="15px" radius="4px" />
        <SkeletonBlock width="76px" height="12px" radius="4px" />
      </div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <SkeletonBlock width="48%" height="14px" radius="4px" />
        <SkeletonBlock width="84px" height="14px" radius="4px" />
      </div>
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock width="27%" height="11px" radius="4px" />
        <SkeletonBlock width="27%" height="11px" radius="4px" />
        <SkeletonBlock width="72px" height="11px" radius="4px" />
      </div>
    </article>
  );
}

/**
 * Customer dashboard skeleton — mirrors DashboardClient below its real
 * PageHeading: Active Orders, Recent Purchases, then the two quick-link
 * buttons. The heading is rendered by the page/route, so it is not
 * duplicated here.
 */
export function DashboardSkeleton() {
  return (
    <div aria-busy="true">
      {[0, 1].map((section) => (
        <section key={section} className="mb-8">
          <div className="mb-4 flex items-baseline justify-between">
            <SkeletonBlock width="130px" height="15px" radius="4px" />
            <SkeletonBlock width="96px" height="12px" radius="4px" />
          </div>
          <OrderCardSkeleton />
          <OrderCardSkeleton />
        </section>
      ))}

      <section className="grid gap-3 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2 rounded-xl border border-border px-4 py-4">
            <SkeletonBlock width="24px" height="24px" radius="6px" />
            <SkeletonBlock width="110px" height="11px" radius="4px" />
          </div>
        ))}
      </section>
      <span className="sr-only">Loading dashboard…</span>
    </div>
  );
}
