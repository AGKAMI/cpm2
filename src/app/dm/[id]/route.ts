/**
 * GET /dm/<productId> — the short WhatsApp link in newsletter posts.
 * Redirects to your WhatsApp chat with the product's prefilled message.
 * The redirect is never cached, so the price in the message is always current.
 */
import { getProduct, productPromotionMap } from "@/lib/store/products";
import { dmRedirectTarget } from "@/lib/store/dm-link";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const productId = /^\d+$/.test(id) ? Number(id) : NaN;

  let location = dmRedirectTarget(null, null);
  if (Number.isSafeInteger(productId) && productId > 0) {
    try {
      const product = await getProduct(productId);
      if (product) {
        const promotion = (await productPromotionMap(product.game)).get(product.id) ?? null;
        location = dmRedirectTarget(product, promotion);
      }
    } catch {
      // A lookup failure still lands the customer on the chat, without the text.
    }
  }

  return new Response(null, {
    status: 302,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}
