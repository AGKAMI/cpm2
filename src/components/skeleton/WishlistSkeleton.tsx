"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Wishlist skeleton — mirrors the wishlist page: PageHeading (rendered by
 * the route's loading file, so not repeated here), the "Saved Vehicles"
 * count line, and the saved-vehicles card grid (name + action, image,
 * description, price row).
 */
export function WishlistSkeleton() {
  return (
    <div aria-busy="true">
      <SkeletonBlock width="170px" height="15px" radius="4px" className="mb-4" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <article
            key={i}
            className="panel flex h-full flex-col rounded-xl border border-border p-4"
            aria-hidden="true"
          >
            <div className="mb-3 flex items-start justify-between gap-2">
              <SkeletonBlock width="55%" height="17px" radius="4px" />
              <SkeletonBlock width="58px" height="24px" radius="6px" />
            </div>
            <SkeletonBlock width="100%" height="128px" radius="8px" className="mb-3" />
            <div className="mb-2 space-y-2">
              <SkeletonBlock width="100%" height="11px" radius="4px" />
              <SkeletonBlock width="72%" height="11px" radius="4px" />
            </div>
            <div className="mt-auto flex items-baseline justify-between gap-2">
              <SkeletonBlock width="84px" height="19px" radius="4px" />
              <SkeletonBlock width="58px" height="20px" radius="4px" />
            </div>
          </article>
        ))}
      </div>
      <span className="sr-only">Loading wishlist…</span>
    </div>
  );
}
