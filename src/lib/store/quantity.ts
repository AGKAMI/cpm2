/**
 * Quantity rules shared by the storefront checkout and the Telegram bot's
 * product card, so both cap the same way.
 */

/** Most units one checkout can buy. Keeps a single order to a sensible size. */
export const MAX_CHECKOUT_QUANTITY = 10;

/** Most units buyable right now: the stock on hand, capped at MAX_CHECKOUT_QUANTITY. */
export function maxQuantity(stock: number): number {
  const inStock = Number.isFinite(stock) ? Math.floor(stock) : 0;
  return Math.max(1, Math.min(MAX_CHECKOUT_QUANTITY, inStock));
}

/** A whole number from 1 to maxQuantity(stock). Anything else becomes 1. */
export function clampQuantity(raw: unknown, stock: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, maxQuantity(stock));
}
