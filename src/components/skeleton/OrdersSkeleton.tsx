"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Orders page skeleton — mirrors the loaded page: summary panel over
 * one grouped purchase-history card with divided rows.
 */
export function OrdersSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl" aria-busy="true">
      <div className="rounded-[24px] border border-border p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-3">
            <SkeletonBlock width="220px" height="34px" radius="0.5rem" />
            <SkeletonBlock width="min(420px, 90%)" height="16px" radius="0.375rem" />
            <SkeletonBlock width="min(360px, 75%)" height="16px" radius="0.375rem" />
          </div>
          <SkeletonBlock width="56px" height="56px" radius="1rem" />
        </div>
      </div>

      <div className="mb-3 mt-8 flex items-center justify-between">
        <SkeletonBlock width="170px" height="22px" radius="0.375rem" />
        <SkeletonBlock width="76px" height="26px" radius="999px" />
      </div>

      <div className="divide-y divide-border overflow-hidden rounded-[24px] border border-border bg-secondary shadow-sm">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-start gap-3 px-4 py-4 sm:px-5">
            <div className="min-w-0 flex-1 space-y-2">
              <SkeletonBlock width="min(320px, 85%)" height="18px" radius="0.375rem" />
              <SkeletonBlock width="min(240px, 65%)" height="14px" radius="0.375rem" />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2">
              <SkeletonBlock width="96px" height="24px" radius="999px" />
              <SkeletonBlock width="64px" height="14px" radius="0.375rem" />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-border pt-5">
        <SkeletonBlock width="52px" height="12px" radius="4px" />
        <SkeletonBlock width="58px" height="12px" radius="4px" />
        <SkeletonBlock width="62px" height="12px" radius="4px" />
      </div>
      <span className="sr-only">Loading orders…</span>
    </div>
  );
}
