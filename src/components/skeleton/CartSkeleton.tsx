"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Cart skeleton — mirrors CartPanel (page and modal variants): heading
 * row, item panels with thumb + qty row, then the checkout panel with
 * identity fields and the checkout button. No padding of its own: the
 * shell (page) or modal body (modal) frames it, like the panel.
 */
export function CartSkeleton({ variant = "modal" }: { variant?: "page" | "modal" }) {
  const page = variant === "page";
  return (
    <div aria-busy="true">
      {/* Heading — title + count/subtotal */}
      <div className={`mb-6 flex items-center justify-between ${page ? "px-4 sm:px-6" : ""}`}>
        <SkeletonBlock width="110px" height="24px" radius="6px" />
        <SkeletonBlock width="130px" height="12px" radius="4px" />
      </div>

      {/* Items */}
      <div className={page ? "space-y-4 px-4 sm:px-6" : "space-y-3"}>
        {[0, 1].map((i) => (
          <section key={i} className="panel rounded-xl border border-border p-4">
            {page ? (
              <div className="mb-2 grid grid-cols-4 items-center gap-4">
                <SkeletonBlock width="100%" height="auto" radius="8px" className="col-span-2 aspect-[4/5]" />
                <div className="col-span-2 space-y-2">
                  <SkeletonBlock width="85%" height="15px" radius="4px" className="ml-auto" />
                  <SkeletonBlock width="45%" height="11px" radius="4px" className="ml-auto" />
                  <SkeletonBlock width="88px" height="18px" radius="4px" className="ml-auto" />
                </div>
              </div>
            ) : (
              <div className="mb-2 flex items-center gap-3">
                <SkeletonBlock width="80px" height="80px" radius="8px" className="shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <SkeletonBlock width="70%" height="15px" radius="4px" />
                  <SkeletonBlock width="42%" height="11px" radius="4px" />
                  <SkeletonBlock width="88px" height="18px" radius="4px" />
                </div>
              </div>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-border px-1 py-3">
              <SkeletonBlock width="118px" height="38px" radius="8px" />
              <SkeletonBlock width="38px" height="38px" radius="8px" />
            </div>
          </section>
        ))}
      </div>

      {/* Checkout panel */}
      <section className={`panel mt-8 rounded-xl border border-border p-6 ${page ? "mx-4 sm:mx-6" : ""}`}>
        <div className="mb-6 flex items-baseline justify-between gap-2">
          <SkeletonBlock width="70px" height="14px" radius="4px" />
          <SkeletonBlock width="110px" height="22px" radius="6px" />
        </div>
        <div className="space-y-3">
          <SkeletonBlock width="100%" height="44px" radius="8px" />
          <SkeletonBlock width="100%" height="44px" radius="8px" />
          <SkeletonBlock width="100%" height="48px" radius="10px" />
          <SkeletonBlock width="55%" height="11px" radius="4px" className="mx-auto" />
        </div>
      </section>
      <span className="sr-only">Loading cart…</span>
    </div>
  );
}
