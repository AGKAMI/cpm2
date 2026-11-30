"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Store home skeleton — mirrors StoreHub block for block (same max-w-3xl
 * frame the hub itself renders): wallet identity + balance cards, the
 * live-activity strip, the image-led Your games cards, then shelves.
 */
export function StoreHomeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24" aria-busy="true">
      {/* Wallet identity card */}
      <div className="flex items-center gap-3 rounded-3xl border border-border bg-secondary p-4">
        <SkeletonBlock width="44px" height="44px" radius="full" className="shrink-0" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <SkeletonBlock width="45%" height="15px" radius="4px" />
          <SkeletonBlock width="30%" height="10px" radius="4px" />
        </div>
      </div>

      {/* Balance card */}
      <div className="mt-3 rounded-3xl border border-border bg-secondary p-5">
        <SkeletonBlock width="40%" height="11px" radius="4px" />
        <div className="mt-3 flex items-end justify-between gap-3">
          <SkeletonBlock width="120px" height="36px" radius="8px" />
          <SkeletonBlock width="110px" height="42px" radius="9999px" />
        </div>
      </div>

      {/* Live activity strip */}
      <div className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <SkeletonBlock width="120px" height="16px" radius="4px" />
          <SkeletonBlock width="70px" height="28px" radius="9999px" />
        </div>
        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="w-[248px] shrink-0 rounded-2xl border border-border bg-secondary p-3"
            >
              <div className="flex items-baseline justify-between gap-2">
                <SkeletonBlock width="55%" height="14px" radius="4px" />
                <SkeletonBlock width="52px" height="12px" radius="4px" />
              </div>
              <SkeletonBlock width="75%" height="11px" radius="4px" className="mt-2" />
            </div>
          ))}
        </div>
      </div>

      {/* Your games — image cards + support tile */}
      <div className="mb-3 mt-8 flex items-center justify-between">
        <SkeletonBlock width="110px" height="18px" radius="4px" />
        <SkeletonBlock width="70px" height="26px" radius="9999px" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1].map((i) => (
          <div
            key={i}
            className="overflow-hidden rounded-3xl border border-border bg-secondary"
          >
            <SkeletonBlock width="100%" height="auto" radius="0px" className="aspect-[16/9]" shimmer={false} />
            <div className="space-y-1.5 px-4 py-3">
              <SkeletonBlock width="60%" height="15px" radius="4px" />
              <SkeletonBlock width="80%" height="11px" radius="4px" />
            </div>
          </div>
        ))}
        <div className="col-span-2 overflow-hidden rounded-3xl border border-border bg-secondary sm:col-span-1">
          <SkeletonBlock width="100%" height="auto" radius="0px" className="aspect-[16/9]" shimmer={false} />
          <div className="space-y-1.5 px-4 py-3">
            <SkeletonBlock width="60%" height="15px" radius="4px" />
            <SkeletonBlock width="80%" height="11px" radius="4px" />
          </div>
        </div>
      </div>

      {/* Shelves */}
      {[0, 1].map((s) => (
        <div key={s} className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <SkeletonBlock width="150px" height="13px" radius="4px" />
            <SkeletonBlock width="60px" height="11px" radius="4px" />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonBlock key={i} width="100%" height="46px" radius="12px" />
            ))}
          </div>
        </div>
      ))}
      <span className="sr-only">Loading store…</span>
    </div>
  );
}
