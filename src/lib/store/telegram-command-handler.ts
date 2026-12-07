/**
 * VANTA GARAGE — Telegram bot screens that need the store database.
 * The text, buttons and parsing live in telegram-commands.ts.
 */

import { getStoreDb } from "@/lib/store-db";
import { getCustomerByPlatformIdentity } from "@/lib/store/customers";
import { listOrders } from "@/lib/store/checkout";
import { getWalletBalance } from "@/lib/store/wallet";
import { getProduct, listProducts, enrichProductsWithCovers } from "@/lib/store/products";
import { clampQuantity, maxQuantity } from "@/lib/store/quantity";
import {
  accountKeyboard,
  homeText,
  helpText,
  mainMenuKeyboard,
  ACCOUNT_VIEWS,
  notLinkedButton,
  notLinkedText,
  privateOnlyText,
  notificationsKeyboard,
  notificationsText,
  ordersText,
  productCardKeyboard,
  productCardText,
  productUnavailableText,
  plainBackKeyboard,
  shopKeyboard,
  shopText,
  storeLinks,
  supportText,
  walletText,
  type Keyboard,
  type NotificationSummary,
  type ShopItem,
  type View,
} from "@/lib/store/telegram-commands";

/** A screen ready to send: HTML text plus its buttons, and a photo for product cards. */
export type BotScreen = { text: string; keyboard: Keyboard; photoUrl?: string | null };

/** How many products the in-chat shop lists. Each is a button to its store page. */
const SHOP_LIMIT = 6;

/** The customer linked to this Telegram account, or null. */
async function linkedCustomerId(telegramUserId: string): Promise<number | null> {
  if (!telegramUserId) return null;
  const linked = await getCustomerByPlatformIdentity("telegram", telegramUserId);
  return linked ? linked.customer.id : null;
}

/**
 * The screen for one button target or command. Account screens never render
 * outside a private chat, and they check the link first.
 */
export async function renderScreen(
  view: View,
  telegramUserId: string,
  origin: string,
  isPrivate = true,
): Promise<BotScreen> {
  const links = storeLinks(origin);

  if (ACCOUNT_VIEWS.has(view) && !isPrivate) {
    return { text: privateOnlyText(), keyboard: plainBackKeyboard() };
  }

  if (view === "home") {
    return { text: homeText(origin), keyboard: mainMenuKeyboard(origin) };
  }
  if (view === "help") {
    return { text: helpText(), keyboard: plainBackKeyboard() };
  }
  if (view === "support") {
    return {
      text: supportText(),
      keyboard: accountKeyboard("🎧 Open support", links.support),
    };
  }
  if (view === "shop") {
    const products = await listProducts({ onlyPublished: true, game: "cpm2" });
    const enriched = await enrichProductsWithCovers(products.slice(0, SHOP_LIMIT), origin);
    const items: ShopItem[] = enriched.map((p) => {
      const base = p.basePriceCents ?? 0;
      const discount = p.discountPercent ?? 0;
      const afterDiscount = discount > 0 ? Math.round((base * (100 - discount)) / 100) : base;
      const priceCents = p.promoPriceCents ?? afterDiscount;
      return {
        id: p.id,
        name: p.name,
        priceCents,
        onSale: discount > 0 || p.promo != null,
      };
    });
    return { text: shopText(items), keyboard: shopKeyboard(items, origin) };
  }

  // Account screens: orders, wallet, notifications.
  const customerId = await linkedCustomerId(telegramUserId);
  if (customerId === null) {
    return { text: notLinkedText(origin), keyboard: notLinkedButton(origin) };
  }

  if (view === "orders") {
    const orders = await listOrders({ customerId });
    return {
      text: ordersText(
        orders.map((o) => ({ id: o.id, orderState: o.orderState, amountCents: o.amountCents, currency: o.currency })),
      ),
      keyboard: accountKeyboard("📦 All orders", links.orders),
    };
  }

  if (view === "wallet") {
    const balanceCents = await getWalletBalance(customerId);
    return {
      text: walletText(balanceCents),
      keyboard: accountKeyboard("💰 Open wallet", links.wallet),
    };
  }

  // notif
  const db = await getStoreDb();
  const settings = await db.execute({
    sql: `SELECT notifications_enabled FROM vanta_customers WHERE id = ?`,
    args: [customerId],
  });
  const enabled = Number((settings.rows[0] as Record<string, unknown> | undefined)?.notifications_enabled ?? 1) === 1;
  const recent = await db.execute({
    sql: `SELECT title, is_read FROM vanta_notifications WHERE customer_id = ? ORDER BY created_at DESC LIMIT 5`,
    args: [customerId],
  });
  const unreadResult = await db.execute({
    sql: `SELECT COUNT(*) AS n FROM vanta_notifications WHERE customer_id = ? AND is_read = 0`,
    args: [customerId],
  });
  const items: NotificationSummary[] = (recent.rows as Record<string, unknown>[]).map((row) => ({
    title: String(row.title ?? ""),
    isRead: Number(row.is_read ?? 0) === 1,
  }));
  const unread = Number((unreadResult.rows[0] as Record<string, unknown> | undefined)?.n ?? 0);
  return {
    text: notificationsText(enabled, unread, items),
    keyboard: notificationsKeyboard(enabled),
  };
}

/**
 * A product card: photo, price for the chosen quantity, and the buy buttons.
 * Only published CPM2 products show; anything else gets a plain message.
 */
export async function renderProduct(productId: number, quantity: number, origin: string): Promise<BotScreen> {
  const product = await getProduct(productId);
  if (!product || !product.isPublished || product.game !== "cpm2") {
    return { text: productUnavailableText(), keyboard: plainBackKeyboard() };
  }
  const [enriched] = await enrichProductsWithCovers([product], origin);
  const base = product.basePriceCents;
  const discount = product.discountPercent ?? 0;
  const afterDiscount = discount > 0 ? Math.round((base * (100 - discount)) / 100) : base;
  const unitCents = enriched.promoPriceCents ?? afterDiscount;
  const stock = product.stockQuantity;
  const qty = clampQuantity(quantity, stock);
  const inStock = stock > 0;
  return {
    text: productCardText({
      name: product.name,
      description: product.description ?? "",
      unitCents,
      baseCents: base,
      onSale: unitCents < base,
      stock,
      quantity: qty,
    }),
    keyboard: productCardKeyboard(product.id, qty, maxQuantity(stock), origin, inStock),
    photoUrl: enriched.coverUrl ?? null,
  };
}

/**
 * Turn order updates on or off for the linked customer, then return the
 * notifications screen showing the new state. Other customers are never touched.
 */
export async function setOrderUpdates(
  telegramUserId: string,
  enabled: boolean,
  origin: string,
  isPrivate = true,
): Promise<BotScreen> {
  if (!isPrivate) return { text: privateOnlyText(), keyboard: plainBackKeyboard() };
  const customerId = await linkedCustomerId(telegramUserId);
  if (customerId === null) {
    return { text: notLinkedText(origin), keyboard: notLinkedButton(origin) };
  }
  const db = await getStoreDb();
  await db.execute({
    sql: `UPDATE vanta_customers SET notifications_enabled = ?, updated_at = ? WHERE id = ?`,
    args: [enabled ? 1 : 0, new Date().toISOString(), customerId],
  });
  return renderScreen("notif", telegramUserId, origin, isPrivate);
}

/** Reply text for a command the bot does not answer. */
export function unknownCommandScreen(origin: string): BotScreen {
  return {
    text: `I don't know that command. Send /help to see the list.`,
    keyboard: mainMenuKeyboard(origin),
  };
}
