"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Product page skeleton — mirrors ProductPageClient: PageHeading, the
 * game-frame hero (CPM2 2096×1168), then the price/stock panel,
 * description panel and purchase panel. No wrapper padding of its own:
 * the shell's <main> frames it, like the page.
 */
export function ProductSkeleton() {
  return (
    <div aria-busy="true">
      {/* PageHeading — back link + product name + rule */}
      <div className="mb-1">
        <div className="flex items-center gap-3">
          <SkeletonBlock width="52px" height="16px" radius="4px" />
          <SkeletonBlock width="min(240px, 60%)" height="34px" radius="6px" />
        </div>
        <div className="rule-double mt-4" />
      </div>

      {/* Hero frame */}
      <section className="mb-6 px-4">
        <div className="relative aspect-[2096/1168] overflow-hidden rounded-[28px] border border-border bg-secondary">
          <SkeletonBlock width="100%" height="100%" radius="28px" />
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-1.5">
            {[0, 1, 2].map((i) => (
              <SkeletonBlock key={i} width={i === 0 ? "20px" : "8px"} height="8px" radius="full" />
            ))}
          </div>
        </div>
      </section>

      <div className="grid gap-6 px-4">
        {/* Price / stock panel */}
        <section className="panel rounded-xl border border-border p-6">
          <div className="mb-5 flex items-baseline gap-2">
            <SkeletonBlock width="130px" height="28px" radius="6px" />
            <SkeletonBlock width="76px" height="26px" radius="6px" />
          </div>
          <div className="flex items-baseline gap-2 border-b border-border pb-5">
            <SkeletonBlock width="46px" height="12px" radius="4px" />
            <SkeletonBlock width="120px" height="14px" radius="4px" />
          </div>
          <SkeletonBlock width="70%" height="13px" radius="4px" className="mt-4" />
        </section>

        {/* Description panel */}
        <section className="panel rounded-xl border border-border p-6">
          <SkeletonBlock width="110px" height="14px" radius="4px" className="mb-3" />
          <div className="space-y-2">
            <SkeletonBlock width="100%" height="13px" radius="4px" />
            <SkeletonBlock width="92%" height="13px" radius="4px" />
            <SkeletonBlock width="64%" height="13px" radius="4px" />
          </div>
        </section>

        {/* Purchase panel */}
        <section className="panel rounded-xl border border-border p-6">
          <SkeletonBlock width="90px" height="14px" radius="4px" className="mb-4" />
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <SkeletonBlock width="70px" height="12px" radius="4px" />
              <SkeletonBlock width="45%" height="14px" radius="4px" />
            </div>
            <div className="flex items-baseline justify-between gap-2 border-t border-border pt-3">
              <SkeletonBlock width="46px" height="12px" radius="4px" />
              <SkeletonBlock width="110px" height="20px" radius="4px" />
            </div>
          </div>
          <SkeletonBlock width="100%" height="48px" radius="10px" className="mt-4" />
          <SkeletonBlock width="100%" height="40px" radius="8px" className="mt-2" />
          <SkeletonBlock width="65%" height="11px" radius="4px" className="mx-auto mt-4" />
        </section>

        {/* Store statistics */}
        <section className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-xl border border-border bg-background py-3">
              <SkeletonBlock width="42px" height="18px" radius="4px" className="mx-auto" />
              <SkeletonBlock width="52px" height="11px" radius="4px" className="mx-auto mt-1.5" />
            </div>
          ))}
        </section>
      </div>
      <span className="sr-only">Loading product…</span>
    </div>
  );
}
