/**
 * VANTA GARAGE — Telegram bot commands: names, parsing and reply text.
 * Pure (no DB or network) so the tests can exercise it. The account-backed
 * replies (orders, wallet, notifications) are in telegram-command-handler.ts.
 */

import { escapeHtml, formatMoney } from "./announcement-format.ts";

export type BotCommand = { command: string; description: string };

/** The commands the store bot answers. Registered with Telegram by scripts/telegram-commands.mjs. */
export const BOT_COMMANDS: BotCommand[] = [
  { command: "start", description: "Welcome and how to use the bot" },
  { command: "help", description: "List the bot commands" },
  { command: "shop", description: "Open the store" },
  { command: "orders", description: "Your recent orders" },
  { command: "wallet", description: "Your wallet balance" },
  { command: "notifications", description: "Your recent notifications" },
  { command: "support", description: "Get help from the store" },
];

/** Commands that need a linked store account. */
export const ACCOUNT_COMMANDS = new Set(["orders", "wallet", "notifications"]);

/**
 * The command name from a message such as "/orders", "/Orders extra" or
 * "/orders@VantaBot". Null for ordinary text.
 */
export function parseBotCommand(text: string): string | null {
  const match = /^\/([A-Za-z0-9_]+)(?:@\S+)?(?:\s|$)/.exec(text.trim());
  return match ? match[1].toLowerCase() : null;
}

/** Store links from the site origin. */
export function storeLinks(origin: string) {
  const base = origin.replace(/\/+$/, "");
  return {
    shop: `${base}/store`,
    orders: `${base}/store/orders`,
    wallet: `${base}/store/wallet`,
    notifications: `${base}/store/notifications`,
    support: `${base}/store/support`,
    profile: `${base}/store/profile`,
  };
}

export function helpText(): string {
  const lines = BOT_COMMANDS.map((c) => `/${c.command} — ${escapeHtml(c.description)}`);
  return `<b>VANTA GARAGE bot</b>\n\n${lines.join("\n")}`;
}

export function startText(origin: string): string {
  const links = storeLinks(origin);
  return (
    `<b>Welcome to VANTA GARAGE.</b>\n\n` +
    `Send /help to see the commands. To see your orders, wallet and notifications here, ` +
    `link your Telegram account from your profile.\n\n` +
    `<a href="${escapeHtml(links.shop)}">Open the store</a>`
  );
}

export function unknownCommandText(): string {
  return "I don't know that command. Send /help to see the list.";
}

export function notLinkedText(origin: string): string {
  const links = storeLinks(origin);
  return (
    `To see this, link your Telegram account first. Open your profile in the store and link Telegram:\n\n` +
    `<a href="${escapeHtml(links.profile)}">Open your profile</a>`
  );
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

export function ordersText(orders: OrderSummary[], origin: string): string {
  const links = storeLinks(origin);
  if (orders.length === 0) {
    return `You have no orders yet.\n\n<a href="${escapeHtml(links.shop)}">Browse the store</a>`;
  }
  const lines = orders.slice(0, 5).map(orderLine);
  return `<b>Your recent orders</b>\n\n${lines.join("\n")}\n\n<a href="${escapeHtml(links.orders)}">All orders</a>`;
}

export function walletText(balanceCents: number, origin: string): string {
  const links = storeLinks(origin);
  return (
    `<b>Your wallet</b>\n\nBalance: ${escapeHtml(formatMoney(balanceCents, "ZAR"))}\n\n` +
    `<a href="${escapeHtml(links.wallet)}">Open your wallet</a>`
  );
}

export type NotificationSummary = { title: string; isRead: boolean };

export function notificationsText(unread: number, items: NotificationSummary[], origin: string): string {
  const links = storeLinks(origin);
  if (items.length === 0) {
    return `You have no notifications yet.`;
  }
  const lines = items.slice(0, 5).map((n) => `${n.isRead ? "•" : "●"} ${escapeHtml(n.title)}`);
  const head = unread > 0 ? `<b>Notifications</b> (${unread} unread)` : `<b>Notifications</b>`;
  return `${head}\n\n${lines.join("\n")}\n\n<a href="${escapeHtml(links.notifications)}">All notifications</a>`;
}

export function supportText(origin: string): string {
  const links = storeLinks(origin);
  return `<b>Support</b>\n\nFor help with an order or your account, open the support page:\n\n<a href="${escapeHtml(links.support)}">Open support</a>`;
}
