"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Admin Product Manager skeleton — mirrors the CURRENT admin layout, not the
 * old stacked page: the EFT action row, then the three-card section menu
 * (Categories / Promotions / Catalogue) that opens one card at a time.
 * PageHeading is rendered by the page itself, so it never pops in.
 */
export function AdminSkeleton() {
  return (
    <div aria-busy="true">
      {/* Top actions — EFT review */}
      <div className="mb-6 flex items-center gap-2">
        <SkeletonBlock width="130px" height="38px" radius="4px" />
      </div>

      {/* Section menu — three doorway cards */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl border-2 border-border bg-background p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <SkeletonBlock width="55%" height="16px" radius="4px" />
              <SkeletonBlock width="64px" height="11px" radius="4px" />
            </div>
            <SkeletonBlock width="90%" height="12px" radius="4px" />
            <SkeletonBlock width="70%" height="12px" radius="4px" className="mt-1.5" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading admin…</span>
    </div>
  );
}


/** Bulk upload — mirrors the CSV Import panel on the bulk page. */
export function AdminBulkSkeleton() {
  return (
    <div aria-busy="true">
      <section className="panel mb-8 rounded-xl border border-border p-8">
        <SkeletonBlock width="110px" height="14px" radius="4px" className="mb-4" />
        <SkeletonBlock width="min(520px, 90%)" height="11px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          <SkeletonBlock width="100%" height="112px" radius="8px" />
          <SkeletonBlock width="150px" height="40px" radius="8px" />
        </div>
      </section>
      <span className="sr-only">Loading bulk upload…</span>
    </div>
  );
}

/** Store configuration — mirrors the System Settings key rows. */
export function AdminConfigSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-6">
        <SkeletonBlock width="140px" height="12px" radius="4px" className="mb-3" />
        <SkeletonBlock width="min(520px, 90%)" height="11px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <article key={i} className="panel rounded-xl border border-border p-4">
              <div className="mb-2 flex items-baseline justify-between"><SkeletonBlock width="40%" height="12px" radius="4px" /><SkeletonBlock width="80px" height="10px" radius="4px" /></div>
              <div className="flex items-center justify-between gap-3"><SkeletonBlock width="55%" height="14px" radius="4px" /><div className="flex gap-1"><SkeletonBlock width="58px" height="32px" radius="6px" /><SkeletonBlock width="68px" height="32px" radius="6px" /></div></div>
              <SkeletonBlock width="120px" height="10px" radius="4px" className="mt-1" />
            </article>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading store configuration…</span>
    </div>
  );
}
