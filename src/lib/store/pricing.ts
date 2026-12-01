/**
 * VANTA GARAGE — product pricing with per-product discounts.
 * Pure math, no server deps — safe to import from client components.
 */

/** The price actually charged: base minus the discount percent (rounded). */
export function discountedPriceCents(basePriceCents: number, discountPercent: number): number {
  const pct = Math.min(Math.max(Math.round(discountPercent), 0), 90);
  if (pct === 0) return basePriceCents;
  return Math.round((basePriceCents * (100 - pct)) / 100);
}

/** Whole cents saved versus the original price. */
export function discountSavingsCents(basePriceCents: number, discountPercent: number): number {
  return basePriceCents - discountedPriceCents(basePriceCents, discountPercent);
}

/**
 * A product discount may carry an end time; past it the discount is over.
 */
export function discountExpired(
  product: { discountExpiresAt?: string | null },
  now: Date = new Date(),
): boolean {
  if (!product.discountExpiresAt) return false;
  const end = new Date(product.discountExpiresAt).getTime();
  return !Number.isNaN(end) && end <= now.getTime();
}

/**
 * The discount percent actually in force right now: the configured percent
 * while its window runs, 0 once the expiry has passed. Every price path
 * (display, single checkout, cart) reads the percent through here, so an
 * expired discount stops applying everywhere at the same moment.
 */
export function liveDiscountPercent(
  product: { discountPercent: number; discountExpiresAt?: string | null },
  now: Date = new Date(),
): number {
  return discountExpired(product, now) ? 0 : product.discountPercent;
}

/**
 * The actual unit price after BOTH discounts: the product's own sale first,
 * then a live product promotion. Display, single checkout and cart checkout
 * all call this so the advertised price is the price that gets charged.
 */
export function effectiveUnitPriceCents(
  product: { basePriceCents: number; discountPercent: number; discountExpiresAt?: string | null },
  promo?: { discountPercent: number } | null,
): number {
  const afterProductDiscount = discountedPriceCents(
    product.basePriceCents,
    liveDiscountPercent(product),
  );
  return promo && promo.discountPercent > 0
    ? discountedPriceCents(afterProductDiscount, promo.discountPercent)
    : afterProductDiscount;
}

/** Approximate Stars for a ZAR amount (whole Stars, ≥1). Client-side display
 *  only — the invoice is always created server-side with the same math. */
export function approxStarsForCents(cents: number, zarPerStar?: number): number {
  // Nearest 5 Stars — identical rule to starsForCents() so what the buyer
  // sees on a card is exactly what the invoice charges.
  //
  // The caller that KNOWS the configured rate must pass it (the products API
  // passes stars.ts's zarPerStar(), which honours STARS_ZAR_PER_STAR). It
  // used to be a second hardcoded 0.24 here, so setting the env made the
  // displayed quote and the charged invoice diverge. Stay pure for client
  // components — never read env in this module.
  const rate = zarPerStar ?? 0.36; // R36 : 100 Stars
  const exact = Math.ceil((cents / 100) / rate);
  return Math.max(5, Math.round(exact / 5) * 5);
}

/** True when a discount is actually in force for this product. */
export function hasDiscount(product: { basePriceCents: number; discountPercent: number; discountExpiresAt?: string | null }): boolean {
  const pct = liveDiscountPercent(product);
  return pct > 0 && discountedPriceCents(product.basePriceCents, pct) < product.basePriceCents;
}
