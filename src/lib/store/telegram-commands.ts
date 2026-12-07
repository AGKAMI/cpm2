/**
 * VANTA GARAGE — Telegram bot: commands, buttons, and reply text.
 * Pure (no DB or network) so the tests can exercise it. The account-backed
 * views (orders, wallet, notifications, shop) are assembled in
 * telegram-command-handler.ts.
 */

import { escapeHtml, formatMoney } from "./announcement-format.ts";

export type BotCommand = { command: string; description: string };

/** The commands the store bot answers. Registered with Telegram by scripts/telegram-commands.mjs. */
export const BOT_COMMANDS: BotCommand[] = [
  { command: "start", description: "Welcome and the main menu" },
  { command: "menu", description: "Open the main menu" },
  { command: "help", description: "List the bot commands" },
  { command: "shop", description: "Browse products" },
  { command: "orders", description: "Your recent orders" },
  { command: "wallet", description: "Your wallet balance" },
  { command: "notifications", description: "Turn order updates on or off" },
  { command: "support", description: "Get help from the store" },
];

/** Commands that need a linked store account. */
export const ACCOUNT_COMMANDS = new Set(["orders", "wallet", "notifications"]);

/** The screens the bot can show. Each one is a button target ("m:<view>"). */
export const VIEWS = ["home", "shop", "orders", "wallet", "notif", "support", "help"] as const;
export type View = (typeof VIEWS)[number];

/** Which screen a command opens. Null for commands the bot does not answer. */
export function commandToView(command: string): View | null {
  switch (command) {
    case "start":
    case "menu":
      return "home";
    case "help":
      return "help";
    case "shop":
      return "shop";
    case "orders":
      return "orders";
    case "wallet":
      return "wallet";
    case "notifications":
      return "notif";
    case "support":
      return "support";
    default:
      return null;
  }
}

/**
 * The command name from a message such as "/orders", "/Orders extra" or
 * "/orders@VantaBot". Null for ordinary text.
 */
export function parseBotCommand(text: string): string | null {
  const match = /^\/([A-Za-z0-9_]+)(?:@\S+)?(?:\s|$)/.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

/**
 * A button press. Data is "m:<view>" or "m:notif:on" / "m:notif:off".
 * Anything else (including the old yes/no/confirm prefixes) is not ours.
 */
export type MenuPress = { view: View; action: "on" | "off" | null };

export function parseMenuPress(data: string): MenuPress | null {
  const match = /^m:(home|shop|orders|wallet|notif|support|help)(?::(on|off))?$/.exec(data);
  if (!match) return null;
  const view = match[1] as View;
  const action = (match[2] as "on" | "off" | undefined) ?? null;
  // Only the notifications screen has an on/off action.
  if (action && view !== "notif") return null;
  return { view, action };
}

/** Store links from the site origin. */
export function storeLinks(origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    base,
    shop: `${base}/store`,
    orders: `${base}/store/orders`,
    wallet: `${base}/store/wallet`,
    notifications: `${base}/store/notifications`,
    support: `${base}/store/support`,
    profile: `${base}/store/profile`,
    product: (id: number) => `${base}/store/products/${id}`,
  };
}

// ---------------------------------------------------------------------------
// Keyboards. Telegram inline buttons: callback buttons (data ≤ 64 bytes) and
// link buttons. Two per row keeps them easy to tap on a phone.
// ---------------------------------------------------------------------------

export type ButtonSpec =
  | { text: string; callback_data: string }
  | { text: string; url: string }
  | { text: string; web_app: { url: string } };
export type Keyboard = ButtonSpec[][];

const cb = (text: string, view: View, action?: "on" | "off"): ButtonSpec => ({
  text,
  callback_data: action ? `m:${view}:${action}` : `m:${view}`,
});
/**
 * A store button that opens the Mini App, so the customer stays in Telegram and
 * is signed in with their Telegram account. Telegram only allows Mini App buttons
 * in private chats; sanitizeKeyboard turns them into links elsewhere.
 */
const miniApp = (text: string, url: string): ButtonSpec => ({ text, web_app: { url } });

/** The "⬅ Menu" button every sub-screen ends with. */
export const BACK_ROW: ButtonSpec[] = [cb("⬅ Menu", "home")];

export function mainMenuKeyboard(origin: string): Keyboard {
  const links = storeLinks(origin);
  return [
    [cb("🛍 Shop", "shop"), cb("📦 My orders", "orders")],
    [cb("💰 My wallet", "wallet"), cb("🔔 Notifications", "notif")],
    [cb("🎧 Support", "support"), cb("❓ Help", "help")],
    [miniApp("🌐 Open the store", links.shop)],
  ];
}

/** The shop's first screen, like the app's home: pick CPM 2 or CPM 1. */
export function gamesKeyboard(origin: string): Keyboard {
  const links = storeLinks(origin);
  return [
    [{ text: "🚗 CPM 2 cars & accounts", callback_data: "g:cpm2" }],
    [{ text: "🚙 CPM 1", callback_data: "g:cpm1" }],
    [miniApp("🛍 Browse everything", links.shop)],
    BACK_ROW,
  ];
}

/** A game's categories, two per row, then "all" and the store link. */
export function categoriesKeyboard(
  game: "cpm1" | "cpm2",
  categories: { id: number; name: string }[],
  origin: string,
): Keyboard {
  const links = storeLinks(origin);
  const rows: Keyboard = [];
  for (let i = 0; i < categories.length; i += 2) {
    rows.push(
      categories.slice(i, i + 2).map((c) => ({
        text: truncate(c.name, 28),
        callback_data: `c:${game}:${c.id}:1`,
      })),
    );
  }
  rows.push([{ text: `🛒 All ${game.toUpperCase()}`, callback_data: `c:${game}:0:1` }]);
  rows.push([miniApp(`🌐 Open ${game.toUpperCase()} in the store`, `${links.base}/store/${game}`)]);
  rows.push([{ text: "⬅ Games", callback_data: "m:shop" }, { text: "⬅ Menu", callback_data: "m:home" }]);
  return rows;
}

/** One page of products in a category, with previous and next. */
export function productPageKeyboard(
  game: "cpm1" | "cpm2",
  categoryId: number,
  page: number,
  pageCount: number,
  items: { id: number; name: string }[],
): Keyboard {
  const rows: Keyboard = items.map((p) => [{ text: truncate(p.name, 40), callback_data: `p:${p.id}:1` }]);
  const nav: ButtonSpec[] = [];
  if (page > 1) nav.push({ text: "◀ Previous", callback_data: `c:${game}:${categoryId}:${page - 1}` });
  if (page < pageCount) nav.push({ text: "Next ▶", callback_data: `c:${game}:${categoryId}:${page + 1}` });
  if (nav.length > 0) rows.push(nav);
  rows.push([{ text: "⬅ Categories", callback_data: `g:${game}` }, { text: "⬅ Menu", callback_data: "m:home" }]);
  return rows;
}

export function accountKeyboard(linkText: string, url: string): Keyboard {
  return [[miniApp(linkText, url)], BACK_ROW];
}

export function notificationsKeyboard(enabled: boolean): Keyboard {
  return [[enabled ? cb("🔕 Turn off", "notif", "off") : cb("🔔 Turn on", "notif", "on")], BACK_ROW];
}

export function plainBackKeyboard(): Keyboard {
  return [BACK_ROW];
}

/** A product-card press: "p:<productId>:<quantity>". Null for anything else. */
export type ProductPress = { productId: number; quantity: number };

export function parseProductPress(data: string): ProductPress | null {
  const match = /^p:(\d{1,10}):(\d{1,2})$/.exec(data);
  if (!match) return null;
  const productId = Number(match[1]);
  const quantity = Number(match[2]);
  if (!Number.isSafeInteger(productId) || productId < 1 || quantity < 1) return null;
  return { productId, quantity };
}

/** A game press: "g:cpm1" or "g:cpm2". */
export function parseGamePress(data: string): "cpm1" | "cpm2" | null {
  const match = /^g:(cpm1|cpm2)$/.exec(data);
  return match ? (match[1] as "cpm1" | "cpm2") : null;
}

/** A category page press: "c:<game>:<categoryId or 0 for all>:<page>". */
export type CategoryPress = { game: "cpm1" | "cpm2"; categoryId: number; page: number };

export function parseCategoryPress(data: string): CategoryPress | null {
  const match = /^c:(cpm1|cpm2):(\d{1,10}):(\d{1,3})$/.exec(data);
  if (!match) return null;
  const categoryId = Number(match[2]);
  const page = Number(match[3]);
  if (!Number.isSafeInteger(categoryId) || page < 1) return null;
  return { game: match[1] as "cpm1" | "cpm2", categoryId, page };
}

/** A Stars payment press: "s:<productId>:<quantity>". */
export function parseStarsPress(data: string): ProductPress | null {
  const match = /^s:(\d{1,10}):(\d{1,2})$/.exec(data);
  if (!match) return null;
  const productId = Number(match[1]);
  const quantity = Number(match[2]);
  if (!Number.isSafeInteger(productId) || productId < 1 || quantity < 1) return null;
  return { productId, quantity };
}

/** Product card buttons: − qty +, buy, the store page, and the way back. */
/** Product card buttons: − qty +, pay (Stars here; EFT and PayFast in the Mini App), the store page, and the way back. */
export function productCardKeyboard(
  productId: number,
  quantity: number,
  maxQty: number,
  origin: string,
  inStock: boolean,
): Keyboard {
  const links = storeLinks(origin);
  const rows: Keyboard = [];
  if (inStock) {
    const fewer = Math.max(1, quantity - 1);
    const more = Math.min(maxQty, quantity + 1);
    rows.push([
      { text: "➖", callback_data: `p:${productId}:${fewer}` },
      { text: `${quantity}`, callback_data: `p:${productId}:${quantity}` },
      { text: "➕", callback_data: `p:${productId}:${more}` },
    ]);
    // Stars pays in the chat. EFT and PayFast open the checkout page in the Mini App, on this product.
    rows.push([{ text: quantity > 1 ? `⭐ Pay ${quantity} with Stars` : "⭐ Pay with Stars", callback_data: `s:${productId}:${quantity}` }]);
    rows.push([
      miniApp("🏦 EFT", `${links.base}/store/checkout/${productId}?qty=${quantity}&pay=eft`),
      miniApp("💳 PayFast", `${links.base}/store/checkout/${productId}?qty=${quantity}&pay=payfast`),
    ]);
  }
  rows.push([miniApp("🔎 View in store", links.product(productId))]);
  rows.push([{ text: "⬅ Games", callback_data: "m:shop" }, { text: "⬅ Menu", callback_data: "m:home" }]);
  return rows;
}

/**
 * Telegram rejects the whole message when one link button is not a valid
 * http(s) URL (for example localhost when the site URL is not configured).
 * Drop those buttons, and any row left empty, so the reply still arrives.
 */
export function sanitizeKeyboard(kb: Keyboard, privateChat = true): Keyboard {
  const httpsOk = (u: string) => /^https:\/\/[^\s]+$/.test(u);
  return kb
    .map((row) =>
      row.flatMap((b): ButtonSpec[] => {
        if ("url" in b) return httpsOk(b.url) ? [b] : [];
        if ("web_app" in b) {
          if (!httpsOk(b.web_app.url)) return [];
          // Mini App buttons only work in private chats. Elsewhere, a plain link to the same page.
          return privateChat ? [b] : [{ text: b.text, url: b.web_app.url }];
        }
        return [b];
      }),
    )
    .filter((row) => row.length > 0);
}

/** Account screens only show in a private chat, so other people in a group cannot see them. */
export const ACCOUNT_VIEWS: ReadonlySet<View> = new Set<View>(["orders", "wallet", "notif"]);

export function privateOnlyText(): string {
  return `For your account, message me privately. Your orders, wallet and notifications are only shown in a private chat.`;
}

/** Shown when a screen fails. Never includes the internal error. */
export function genericErrorText(): string {
  return `Something went wrong. Please try again in a moment.`;
}

// ---------------------------------------------------------------------------
// Reply text (HTML). Short lines, because the screens are read on phones.
// ---------------------------------------------------------------------------

export function truncate(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : value;
}

export function helpText(): string {
  const lines = BOT_COMMANDS.map((c) => `/${c.command} — ${escapeHtml(c.description)}`);
  return `<b>VANTA GARAGE bot</b>\n\n${lines.join("\n")}`;
}

export function homeText(origin: string): string {
  const links = storeLinks(origin);
  return (
    `<b>Welcome to VANTA GARAGE.</b>\n\n` +
    `Browse products, check your orders and wallet, and get order updates, all from this chat.\n\n` +
    `Tap a button below. Send /help for the list of commands.`
  );
}

export function notLinkedText(origin: string): string {
  const links = storeLinks(origin);
  return (
    `To see this, link your Telegram account first. Tap the button below to open your profile in the store and link Telegram.`
  );
}

export function notLinkedButton(origin: string): Keyboard {
  return accountKeyboard("👤 Link my account", storeLinks(origin).profile);
}

/** "awaiting_payment" -> "Awaiting payment". */
export function stateLabel(state: string): string {
  const words = state.replace(/_/g, " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Unknown";
}

export type OrderSummary = {
  id: string;
  orderState: string;
  amountCents: number;
  currency: string;
};

export function orderLine(order: OrderSummary): string {
  return (
    `<code>${escapeHtml(order.id)}</code> · ${escapeHtml(stateLabel(order.orderState))} · ` +
    `${escapeHtml(formatMoney(order.amountCents, order.currency || "ZAR"))}`
  );
}

export function ordersText(orders: OrderSummary[]): string {
  if (orders.length === 0) {
    return `You have no orders yet.`;
  }
  const lines = orders.slice(0, 5).map(orderLine);
  return `<b>Your recent orders</b>\n\n${lines.join("\n")}`;
}

export function walletText(balanceCents: number): string {
  return `<b>Your wallet</b>\n\nBalance: ${escapeHtml(formatMoney(balanceCents, "ZAR"))}`;
}

export type NotificationSummary = { title: string; isRead: boolean };

export function notificationsText(enabled: boolean, unread: number, items: NotificationSummary[]): string {
  const status = enabled
    ? `<b>Order updates are on.</b> You'll get payment, delivery and order updates here.`
    : `<b>Order updates are off.</b> You won't get updates here until you turn them on.`;
  if (items.length === 0) {
    return `<b>Notifications</b>\n\n${status}\n\nYou have no notifications yet.`;
  }
  const lines = items.slice(0, 5).map((n) => `${n.isRead ? "•" : "●"} ${escapeHtml(truncate(n.title, 80))}`);
  const head = unread > 0 ? `<b>Notifications</b> (${unread} unread)` : `<b>Notifications</b>`;
  return `${head}\n\n${status}\n\n${lines.join("\n")}`;
}

export type ShopItem = { id: number; name: string; priceCents: number; onSale: boolean };

export function gamesText(): string {
  return `<b>Shop</b>\n\nChoose a game to browse.`;
}

export function categoriesText(game: "cpm1" | "cpm2", hasCategories: boolean): string {
  const title = game.toUpperCase();
  return hasCategories
    ? `<b>${title}</b>\n\nChoose a category.`
    : `<b>${title}</b>\n\nNothing is listed here yet.`;
}

export function shopText(items: ShopItem[]): string {
  if (items.length === 0) {
    return `<b>Shop</b>\n\nNothing is listed right now. Check back soon.`;
  }
  const lines = items.map((p) => {
    const tag = p.onSale ? " 🏷" : "";
    return `• ${escapeHtml(truncate(p.name, 60))} — ${escapeHtml(formatMoney(p.priceCents, "ZAR"))}${tag}`;
  });
  return `<b>Products</b>\n\nTap a product to see it and buy.\n\n${lines.join("\n")}`;
}

/** Caption for a product card. Photo captions are capped at 1024 characters, so keep it short. */
export function productCardText(p: {
  name: string;
  description: string;
  unitCents: number;
  baseCents: number;
  onSale: boolean;
  stock: number;
  quantity: number;
}): string {
  const money = (cents: number) => escapeHtml(formatMoney(cents, "ZAR"));
  const desc = p.description.trim() ? `\n${escapeHtml(truncate(p.description.trim(), 180))}\n` : "\n";
  const price = p.onSale ? `${money(p.unitCents)} <s>${money(p.baseCents)}</s>` : money(p.unitCents);
  const stockLine = p.stock > 0 ? `In stock: ${p.stock}` : `Out of stock`;
  const total = p.stock > 0 ? `\nTotal: <b>${money(p.unitCents * p.quantity)}</b>` : "";
  const qtyLine = p.stock > 0 ? `\nQuantity: ${p.quantity}` : "";
  return `<b>${escapeHtml(truncate(p.name, 60))}</b>${desc}\nPrice: ${price}\n${stockLine}${qtyLine}${total}`;
}

export function productUnavailableText(): string {
  return `That product is not available right now.`;
}

export function supportText(): string {
  return `<b>Support</b>\n\nFor help with an order or your account, open the support page:`;
}
