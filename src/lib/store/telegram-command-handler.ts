/**
 * VANTA GARAGE — Telegram bot screens that need the store database.
 * The text, buttons and parsing live in telegram-commands.ts.
 */

import { getStoreDb } from "@/lib/store-db";
import { getCustomerByPlatformIdentity } from "@/lib/store/customers";
import { listOrders } from "@/lib/store/checkout";
import { getWalletBalance } from "@/lib/store/wallet";
import { randomUUID } from "node:crypto";
import { ApiError } from "@/lib/api";
import { getProduct, listCategories, listProducts, enrichProductsWithCovers } from "@/lib/store/products";
import { startCheckoutOrder } from "@/lib/store/checkout-start";
import { starsForCents } from "@/lib/store/stars";
import { sectionForKind, type StoreSection } from "@/lib/store/catalogue";
import { TELEGRAM_COVERS } from "@/lib/store/covers";
import { escapeHtml, formatMoney } from "@/lib/store/announcement-format";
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
  genericErrorText,
  truncate,
  categoriesText,
  gamesText,
  plainBackKeyboard,
  BACK_ROW,
  categoriesKeyboard,
  gamesKeyboard,
  productPageKeyboard,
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

/** Products per page in the chat shop. */
const PAGE_SIZE = 6;

/** The price a customer pays per unit: product sale first, then a live promotion. */
function unitPriceOf(p: { basePriceCents?: number; discountPercent?: number; promoPriceCents?: number | null }): {
  priceCents: number;
  onSale: boolean;
} {
  const base = p.basePriceCents ?? 0;
  const discount = p.discountPercent ?? 0;
  const afterDiscount = discount > 0 ? Math.round((base * (100 - discount)) / 100) : base;
  return { priceCents: p.promoPriceCents ?? afterDiscount, onSale: discount > 0 || p.promoPriceCents != null };
}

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
    return {
      text: homeText(origin),
      keyboard: mainMenuKeyboard(origin),
      photoUrl: coverUrl(origin, TELEGRAM_COVERS.welcome),
    };
  }
  if (view === "help") {
    return { text: helpText(), keyboard: plainBackKeyboard() };
  }
  if (view === "support") {
    return {
      text: supportText(),
      keyboard: accountKeyboard("🎧 Open support", links.support),
      photoUrl: coverUrl(origin, TELEGRAM_COVERS.support),
    };
  }
  if (view === "shop") {
    return { text: gamesText(), keyboard: gamesKeyboard(origin), photoUrl: coverUrl(origin, TELEGRAM_COVERS.store) };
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
 * An absolute cover URL Telegram can fetch. Telegram only accepts https photo
 * URLs, so a local development origin gets no photo and the screen stays text.
 */
function coverUrl(origin: string, path: string): string | null {
  return origin.startsWith("https://") ? `${origin.replace(/\/+$/, "")}${path}` : null;
}

/** A game's categories, like the app's home page for that game. */
export async function renderCategories(game: "cpm1" | "cpm2", origin: string): Promise<BotScreen> {
  const categories = await listCategories(game);
  return {
    text: categoriesText(game, categories.length > 0),
    keyboard: categoriesKeyboard(game, categories.map((c) => ({ id: c.id, name: c.name })), origin),
    photoUrl: coverUrl(origin, TELEGRAM_COVERS.game[game]),
  };
}

/**
 * The app's section cover for a category's products: the section that holds
 * most of them. Null when that section has no cover of its own.
 */
function sectionCoverFor(
  game: "cpm1" | "cpm2",
  products: { kind?: string | null }[],
): string | null {
  const counts = new Map<StoreSection, number>();
  for (const p of products) {
    const section = sectionForKind(p.kind);
    counts.set(section, (counts.get(section) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  if (!best) return null;
  return TELEGRAM_COVERS.section[game][best[0] as "accounts" | "cars" | "services"] ?? null;
}

/** One page of a category's products (categoryId 0 = every product in the game). */
export async function renderCategoryProducts(
  game: "cpm1" | "cpm2",
  categoryId: number,
  page: number,
  origin: string,
): Promise<BotScreen> {
  const all = await listProducts({ onlyPublished: true, game });
  const matching = categoryId === 0 ? all : all.filter((p) => p.categoryId === categoryId);
  // A category shows the cover of the section its products sit in (the app's
  // Cars, Services or Accounts tile); "all" shows the game's home cover.
  const sectionCover = categoryId === 0 ? null : sectionCoverFor(game, matching);
  const photoUrl = coverUrl(origin, sectionCover ?? TELEGRAM_COVERS.game[game]);
  if (matching.length === 0) {
    return {
      text: `<b>${game.toUpperCase()}</b>\n\nNothing is listed here yet.`,
      keyboard: productPageKeyboard(game, categoryId, 1, 1, []),
      photoUrl,
    };
  }
  const pageCount = Math.max(1, Math.ceil(matching.length / PAGE_SIZE));
  const current = Math.min(Math.max(1, page), pageCount);
  const slice = matching.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const enriched = await enrichProductsWithCovers(slice, origin);
  const items: ShopItem[] = enriched.map((p) => ({ id: p.id, name: p.name, ...unitPriceOf(p) }));
  const pageLine = pageCount > 1 ? `\n\nPage ${current} of ${pageCount}` : "";
  return {
    text: shopText(items) + pageLine,
    keyboard: productPageKeyboard(
      game,
      categoryId,
      current,
      pageCount,
      items.map((i) => ({ id: i.id, name: i.name })),
    ),
    photoUrl,
  };
}

/**
 * Buy with Telegram Stars in the chat: creates the order (the same checks and
 * price as the web checkout), then gives a Pay button that opens Telegram's
 * payment sheet. Private chats only, since it shows an order.
 */
export async function startStarsPayment(
  telegramUserId: string,
  productId: number,
  quantity: number,
  origin: string,
  isPrivate: boolean,
): Promise<BotScreen> {
  const back = plainBackKeyboard();
  if (!isPrivate) {
    return { text: `To pay, message me privately. Orders are only shown in a private chat.`, keyboard: back };
  }
  const linked = telegramUserId ? await getCustomerByPlatformIdentity("telegram", telegramUserId) : null;
  if (!linked) return { text: notLinkedText(origin), keyboard: notLinkedButton(origin) };
  const customer = linked.customer;
  if (!customer.playerId?.trim() || !customer.inGameName?.trim()) {
    return {
      text: `Before you pay, add your CPM2 Player ID and in-game name in your profile. Then tap Pay again.`,
      keyboard: accountKeyboard("👤 Open my profile", storeLinks(origin).profile),
    };
  }
  const product = await getProduct(productId);
  if (!product) return { text: productUnavailableText(), keyboard: back };
  const qty = clampQuantity(quantity, product.stockQuantity);
  try {
    const started = await startCheckoutOrder({
      customer,
      productId,
      quantity: qty,
      paymentMethod: "stars",
      playerId: customer.playerId.trim().toUpperCase(),
      inGameName: customer.inGameName.trim(),
      // A fresh key per tap: each tap is its own order, so a repeat tap cannot pay a paid order again.
      idempotencyKey: randomUUID(),
    });
    const order = started.result.order;
    const stars = starsForCents(order.amountCents);
    const invoice = started.starsInvoiceUrl;
    if (!invoice) return { text: genericErrorText(), keyboard: back };
    return {
      text:
        `<b>Pay with Telegram Stars</b>\n\n` +
        `${escapeHtml(truncate(product.name, 60))} × ${qty}\n` +
        `Total: ${escapeHtml(formatMoney(order.amountCents, "ZAR"))} (≈ ${stars} ⭐)\n\n` +
        `Tap Pay to finish. Order <code>${escapeHtml(String(order.id))}</code> will be delivered to ${escapeHtml(customer.inGameName)}.`,
      keyboard: [[{ text: `⭐ Pay ${stars} Stars`, url: invoice }], BACK_ROW],
    };
  } catch (err) {
    // Stock, product or currency problems come with a message written for the customer.
    if (err instanceof ApiError) return { text: escapeHtml(err.message), keyboard: back };
    throw err;
  }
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
