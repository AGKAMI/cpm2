"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Checkout skeleton — mirrors CheckoutClient: back/Checkout header row,
 * the selected-vehicle card (4/3 image), the details panel, and the
 * payment-method cards. No wrapper padding of its own: the shell's
 * <main> frames it, like the page.
 */
export function CheckoutSkeleton() {
  return (
    <div aria-busy="true">
      {/* Header — back, Checkout, options */}
      <div className="mb-6 flex items-center justify-between px-4 sm:px-6">
        <SkeletonBlock width="64px" height="16px" radius="4px" />
        <SkeletonBlock width="90px" height="20px" radius="5px" />
        <SkeletonBlock width="28px" height="28px" radius="full" />
      </div>

      {/* Selected vehicle */}
      <section className="panel mb-6 rounded-xl border border-border p-4">
        <SkeletonBlock width="100%" height="auto" radius="8px" className="mb-3 aspect-[4/3]" />
        <SkeletonBlock width="60%" height="15px" radius="4px" className="mb-1" />
        <div className="flex items-baseline justify-between gap-2">
          <SkeletonBlock width="100px" height="18px" radius="4px" />
          <SkeletonBlock width="70px" height="12px" radius="4px" />
        </div>
      </section>

      {/* Details panel */}
      <section className="panel mb-6 rounded-xl border border-border p-6">
        <SkeletonBlock width="150px" height="14px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          <SkeletonBlock width="100%" height="44px" radius="8px" />
          <SkeletonBlock width="100%" height="44px" radius="8px" />
          <SkeletonBlock width="100%" height="44px" radius="8px" />
        </div>
      </section>

      {/* Payment methods */}
      <section className="panel mb-6 rounded-xl border border-border p-6">
        <SkeletonBlock width="130px" height="14px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex items-center gap-3 rounded-xl border border-border p-4"
            >
              <SkeletonBlock width="20px" height="20px" radius="full" className="shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonBlock width="45%" height="14px" radius="4px" />
                <SkeletonBlock width="70%" height="11px" radius="4px" />
              </div>
              <SkeletonBlock width="56px" height="18px" radius="4px" />
            </div>
          ))}
        </div>
      </section>

      {/* EFT proof upload */}
      <section className="panel mb-6 rounded-xl border border-border p-6">
        <SkeletonBlock width="150px" height="14px" radius="4px" className="mb-4" />
        <SkeletonBlock width="100%" height="112px" radius="8px" />
        <SkeletonBlock width="180px" height="11px" radius="4px" className="mt-3" />
      </section>

      {/* EFT bank details */}
      <section className="panel mb-6 rounded-xl border border-border p-6">
        <div className="mb-4 flex items-center justify-between">
          <SkeletonBlock width="140px" height="14px" radius="4px" />
          <SkeletonBlock width="92px" height="28px" radius="6px" />
        </div>
        <div className="space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between rounded-md border border-border bg-background p-3">
              <SkeletonBlock width="90px" height="12px" radius="4px" />
              <SkeletonBlock width="130px" height="12px" radius="4px" />
            </div>
          ))}
        </div>
      </section>

      {/* Order summary + confirm */}
      <section className="panel mb-6 rounded-xl border border-border p-6">
        <SkeletonBlock width="130px" height="14px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          <div className="flex justify-between"><SkeletonBlock width="70px" height="11px" radius="4px" /><SkeletonBlock width="90px" height="11px" radius="4px" /></div>
          <div className="flex justify-between border-t border-border pt-3"><SkeletonBlock width="50px" height="14px" radius="4px" /><SkeletonBlock width="110px" height="14px" radius="4px" /></div>
        </div>
      </section>
      <SkeletonBlock width="100%" height="48px" radius="10px" />
      <SkeletonBlock width="240px" height="11px" radius="4px" className="mx-auto mt-6" />
      <span className="sr-only">Loading checkout…</span>
    </div>
  );
}

/** Bulk cart checkout — mirrors CartCheckoutPage below its PageHeading:
 *  a centred confirmation panel, not the single-product checkout form. */
export function BulkCheckoutSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-1">
        <div className="flex items-center gap-3">
          <SkeletonBlock width="92px" height="32px" radius="9999px" />
          <SkeletonBlock width="190px" height="40px" radius="6px" />
        </div>
        <div className="rule-double mt-4" />
      </div>
      <div className="px-4 py-8 sm:px-6">
        <div className="mx-auto max-w-sm text-center">
          <SkeletonBlock width="170px" height="20px" radius="5px" className="mx-auto mb-2" />
          <SkeletonBlock width="100%" height="14px" radius="4px" className="mb-2" />
          <SkeletonBlock width="82%" height="14px" radius="4px" className="mx-auto mb-4" />
          <SkeletonBlock width="92%" height="11px" radius="4px" className="mx-auto mb-6" />
          <SkeletonBlock width="100%" height="44px" radius="8px" />
        </div>
      </div>
      <span className="sr-only">Loading bulk checkout…</span>
    </div>
  );
}
