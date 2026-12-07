/**
 * VANTA GARAGE — starts a checkout: validates the product, prices it the way
 * the storefront shows it, creates the order, and (for Stars) the invoice link.
 *
 * Shared by the checkout API (web and Mini App) and the Telegram bot, so both
 * charge the same amount and reserve stock the same way.
 */

import type { Customer, Product } from "@/lib/store-types";
import { ApiError } from "@/lib/api";
import { createOrder, findReusableStarsOrder } from "@/lib/store/checkout";
import { getProduct, productPromotionMap } from "@/lib/store/products";
import { isPayFastConfigured } from "@/lib/store/payfast";
import { createStarsInvoiceLink, starsForCents } from "@/lib/store/stars";
import { effectiveUnitPriceCents } from "@/lib/store/pricing";

export type StartCheckoutInput = {
  customer: Customer;
  productId: number;
  quantity: number;
  paymentMethod: "eft" | "payfast" | "stars" | "wallet";
  /** Normalised Player ID (trimmed, upper case). */
  playerId: string;
  /** Trimmed in-game name. */
  inGameName: string;
  /** The client's key. Namespaced by the customer below, so it cannot be replayed across accounts. */
  idempotencyKey: string;
};

export type StartedCheckout = {
  product: Product;
  /** The created order and its stock reservation (createOrder's result). */
  result: Awaited<ReturnType<typeof createOrder>>;
  /** Telegram invoice link for Stars orders; null otherwise. */
  starsInvoiceUrl: string | null;
};

export async function startCheckoutOrder(input: StartCheckoutInput): Promise<StartedCheckout> {
  const { customer, paymentMethod } = input;

  const product = await getProduct(input.productId);
  if (!product) {
    throw new ApiError(404, "product_not_found", "That vehicle isn't in the catalogue.");
  }
  if (!product.isPublished) {
    throw new ApiError(400, "product_unpublished", "That vehicle isn't available for purchase.");
  }
  // PayFast settles in ZAR, Telegram Stars price from a ZAR-per-star rate,
  // and the wallet holds ZAR cents. Letting a USD/GBP product through one
  // of those gateways would charge its ZAR-denominated amount while
  // labelling the order in the foreign currency. EFT is a manual transfer
  // the reviewer verifies, so it may settle in the buyer's currency.
  if (
    paymentMethod !== "eft" &&
    (product.currency || "ZAR").toUpperCase() !== "ZAR"
  ) {
    throw new ApiError(
      400,
      "UNSUPPORTED_GATEWAY_CURRENCY",
      "Card, Stars and wallet payments are available in ZAR only. Choose EFT for this item.",
    );
  }

  // Refuse before the order exists: without PayFast credentials there is no
  // payment URL, and the buyer would land on an unpaid order with no way to pay.
  if (paymentMethod === "payfast" && !isPayFastConfigured()) {
    throw new ApiError(503, "payfast_unconfigured", "Card payments are not available right now.");
  }

  // Charge the price the storefront advertised: product sale first, then a
  // live product promotion attached to this product.
  const promos = await productPromotionMap(product.game);
  const unitCents = effectiveUnitPriceCents(product, promos.get(product.id));
  const amountCents = unitCents * input.quantity;

  // A repeat Stars tap reuses the unpaid order for the same product, quantity
  // and price, instead of reserving more stock and leaving another order open.
  const reusable =
    paymentMethod === "stars"
      ? await findReusableStarsOrder({
          customerId: customer.id,
          productId: input.productId,
          quantity: input.quantity,
          amountCents,
        })
      : null;

  const result = reusable
    ? { order: reusable, reservedUntil: reusable.reservedUntil ?? "" }
    : await createOrder({
      customerId: customer.id,
      productId: input.productId,
      quantity: input.quantity,
      amountCents,
      // Gateway methods settle in the product's base currency (gated to ZAR
      // above). EFT may settle in the buyer's currency preference.
      currency: paymentMethod === "eft" ? customer.currencyPref || product.currency : product.currency,
      paymentMethod,
      playerId: input.playerId,
      inGameName: input.inGameName,
      // Namespace the client key with the RESOLVED customer, so a replayed key
      // cannot return someone else's order.
      idempotencyKey: `customer_${customer.id}:${input.idempotencyKey}`,
  });

  // Telegram Stars — the invoice link the buyer opens to pay in Telegram.
  let starsInvoiceUrl: string | null = null;
  if (paymentMethod === "stars") {
    starsInvoiceUrl = await createStarsInvoiceLink({
      title: `VANTA GARAGE — ${product.name}`.slice(0, 32),
      description: `In-game delivery to ${input.inGameName} (${input.playerId})`.slice(0, 255),
      payload: String(result.order.id),
      starAmount: starsForCents(result.order.amountCents),
    });
  }

  return { product, result, starsInvoiceUrl };
}
