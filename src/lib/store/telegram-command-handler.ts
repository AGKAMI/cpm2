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
import { TELEGRAM_COVERS, type GameKey } from "@/lib/store/covers";
import {
  accountOption,
  accountTypeProducts,
  accountTypesKeyboard,
  carCategoriesKeyboard,
  gameLabel,
  gameSectionsKeyboard,
  paginate,
  productListKeyboard,
  productsInSection,
  sectionEmoji,
  sectionTitle,
  typeEmoji,
  type ShopProduct,
  type ShopSection,
} from "@/lib/store/telegram-shop";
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
  gamesText,
  plainBackKeyboard,
  BACK_ROW,
  gamesKeyboard,
  storeLinks,
  supportText,
  walletText,
  type Keyboard,
  type NotificationSummary,
  type View,
} from "@/lib/store/telegram-commands";

/** A screen ready to send: HTML text plus its buttons, and a photo for product cards. */
export type BotScreen = { text: string; keyboard: Keyboard; photoUrl?: string | null };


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

/** Shop: a game's sections (Accounts, Cars, and Services for CPM 1), with the game's cover. */
export async function renderGameSections(game: GameKey, origin: string): Promise<BotScreen> {
  return {
    text: `<b>${gameLabel(game)}</b>\n\nPick what you're shopping for.`,
    keyboard: gameSectionsKeyboard(game),
    photoUrl: coverUrl(origin, TELEGRAM_COVERS.game[game]),
  };
}

/** The game's products that have an image, the same set the app shows. */
async function shopProducts(game: GameKey, origin: string): Promise<ShopProduct[]> {
  const all = await listProducts({ onlyPublished: true, game });
  return enrichProductsWithCovers(all, origin);
}

/** One product list screen: the title, one page of product buttons, and its cover. */
function listScreen(args: {
  title: string;
  emoji: string;
  items: ShopProduct[];
  page: number;
  navTo: (page: number) => string;
  back: { text: string; callback_data: string };
  photo: string | null;
}): BotScreen {
  if (args.items.length === 0) {
    return {
      text: `<b>${escapeHtml(args.title)}</b>\n\nNothing is listed here yet.`,
      keyboard: productListKeyboard([], args.emoji, 1, 1, args.navTo, args.back),
      photoUrl: args.photo,
    };
  }
  const { current, pageCount, slice } = paginate(args.items, args.page);
  const pageLine = pageCount > 1 ? ` — page ${current} of ${pageCount}` : "";
  return {
    text: `<b>${escapeHtml(args.title)}</b>\n\n${args.items.length} available${pageLine}. Tap one to see it.`,
    keyboard: productListKeyboard(slice, args.emoji, current, pageCount, args.navTo, args.back),
    photoUrl: args.photo,
  };
}

/** A section screen: account types, car categories, or the service list. */
export async function renderSection(
  game: GameKey,
  section: ShopSection,
  page: number,
  origin: string,
): Promise<BotScreen> {
  const title = `${gameLabel(game)} · ${sectionTitle(section)}`;
  const sectionCover = TELEGRAM_COVERS.section[game];
  if (section === "accounts") {
    return {
      text: `<b>${escapeHtml(title)}</b>\n\nPick an account type.`,
      keyboard: accountTypesKeyboard(game),
      photoUrl: coverUrl(origin, sectionCover.accounts ?? TELEGRAM_COVERS.game[game]),
    };
  }
  if (section === "cars") {
    const categories = await listCategories(game);
    return {
      text:
        categories.length > 0
          ? `<b>${escapeHtml(title)}</b>\n\nPick a category.`
          : `<b>${escapeHtml(title)}</b>\n\nNothing is listed here yet.`,
      keyboard: carCategoriesKeyboard(
        game,
        categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
      ),
      photoUrl: coverUrl(origin, sectionCover.cars ?? TELEGRAM_COVERS.game[game]),
    };
  }
  const items = productsInSection(await shopProducts(game, origin), game, "services");
  return listScreen({
    title,
    emoji: sectionEmoji("services"),
    items,
    page,
    navTo: (p) => `k:${game}:services:${p}`,
    back: { text: `⬅ ${gameLabel(game)}`, callback_data: `g:${game}` },
    photo: coverUrl(origin, sectionCover.services ?? TELEGRAM_COVERS.game[game]),
  });
}

/** One account type's products, under that type's own cover. */
export async function renderAccountType(
  game: GameKey,
  slug: string,
  page: number,
  origin: string,
): Promise<BotScreen> {
  const option = accountOption(game, slug);
  if (!option) return { text: productUnavailableText(), keyboard: plainBackKeyboard() };
  const categories = await listCategories(game);
  const accounts = productsInSection(await shopProducts(game, origin), game, "accounts");
  const items = accountTypeProducts(
    accounts,
    option,
    categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })),
  );
  return listScreen({
    title: `${gameLabel(game)} · ${option.label}`,
    emoji: typeEmoji(slug),
    items,
    page,
    navTo: (p) => `a:${game}:${slug}:${p}`,
    back: { text: "⬅ Accounts", callback_data: `k:${game}:accounts:1` },
    photo: coverUrl(origin, option.image),
  });
}

/** A category's own art as a URL Telegram can fetch; null when the category has none. */
function categoryPhoto(origin: string, imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("https://")) return imageUrl;
  return coverUrl(origin, imageUrl);
}

/** One car category's products (categoryId 0 = every car in the game). */
export async function renderCategoryProducts(
  game: GameKey,
  categoryId: number,
  page: number,
  origin: string,
): Promise<BotScreen> {
  const categories = await listCategories(game);
  const cars = productsInSection(await shopProducts(game, origin), game, "cars");
  const items = categoryId === 0 ? cars : cars.filter((p) => p.categoryId === categoryId);
  const name =
    categoryId === 0 ? "All cars" : (categories.find((c) => c.id === categoryId)?.name ?? "Cars");
  return listScreen({
    title: `${gameLabel(game)} · ${name}`,
    emoji: sectionEmoji("cars"),
    items,
    page,
    navTo: (p) => `c:${game}:${categoryId}:${p}`,
    back: { text: "⬅ Cars", callback_data: `k:${game}:cars:1` },
    photo:
      categoryPhoto(origin, categoryId === 0 ? null : categories.find((c) => c.id === categoryId)?.imageUrl) ??
      coverUrl(origin, TELEGRAM_COVERS.section[game].cars ?? TELEGRAM_COVERS.game[game]),
  });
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
