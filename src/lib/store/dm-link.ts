/**
 * Where the short DM link goes. Pure (no DB imports) so the tests can check it.
 * The message is rebuilt from the product at tap time, so the price a customer
 * reads is the one the store charges now, not the price when the post went out.
 */
import type { Product, Promotion } from "../store-types.ts";
import {
  CONTACT,
  buildPrefilledMessage,
  whatsappPrefilledLink,
  type ProductAnnouncement,
} from "./announcement-format.ts";

/** The product as the price rules read it: same fields the announcement uses. */
export function announcementFromProduct(product: Product, promotion: Promotion | null): ProductAnnouncement {
  return {
    kind: "new_product",
    id: product.id,
    name: product.name,
    currency: product.currency,
    basePriceCents: product.basePriceCents,
    discountPercent: product.discountPercent,
    discountMessage: "",
    discountEndsAt: product.discountExpiresAt,
    isSale: product.isSale,
    isPublished: product.isPublished,
    options: [],
    promotion: promotion
      ? {
          title: promotion.title,
          code: promotion.discountCode,
          percent: promotion.discountPercent,
          isActive: promotion.isActive,
          startsAt: promotion.startDate,
          endsAt: promotion.endDate,
        }
      : null,
  };
}

/**
 * The WhatsApp URL a short link redirects to. A published product gets the
 * prefilled chat; a missing or hidden product gets the plain number, so the
 * customer still reaches the owner.
 */
export function dmRedirectTarget(
  product: Product | null,
  promotion: Promotion | null,
  at: number = Date.now(),
): string {
  if (!product || !product.isPublished) return `https://wa.me/${CONTACT.whatsappNumber}`;
  return whatsappPrefilledLink(buildPrefilledMessage(announcementFromProduct(product, promotion), at));
}
