/**
 * VANTA GARAGE — Telegram bot command replies that need the store database.
 * The text and parsing live in telegram-commands.ts.
 */

import { getStoreDb } from "@/lib/store-db";
import { getCustomerByPlatformIdentity } from "@/lib/store/customers";
import { listOrders } from "@/lib/store/checkout";
import { getWalletBalance } from "@/lib/store/wallet";
import {
  ACCOUNT_COMMANDS,
  BOT_COMMANDS,
  helpText,
  notLinkedText,
  notificationsText,
  ordersText,
  startText,
  storeLinks,
  supportText,
  unknownCommandText,
  walletText,
  type NotificationSummary,
} from "@/lib/store/telegram-commands";

/**
 * The HTML reply for one command from a Telegram user. Account commands
 * answer only for a Telegram ID linked to a store account; anyone else is
 * told how to link.
 */
export async function replyToBotCommand(command: string, telegramUserId: string, origin: string): Promise<string> {
  if (!BOT_COMMANDS.some((c) => c.command === command)) return unknownCommandText();
  if (command === "start") return startText(origin);
  if (command === "help") return helpText();
  if (command === "shop") {
    return `<a href="${storeLinks(origin).shop}">Open the store</a>`;
  }
  if (command === "support") return supportText(origin);

  if (!ACCOUNT_COMMANDS.has(command)) return unknownCommandText();
  if (!telegramUserId) return notLinkedText(origin);

  const linked = await getCustomerByPlatformIdentity("telegram", telegramUserId);
  if (!linked) return notLinkedText(origin);
  const customerId = linked.customer.id;

  if (command === "orders") {
    const orders = await listOrders({ customerId });
    return ordersText(
      orders.map((o) => ({ id: o.id, orderState: o.orderState, amountCents: o.amountCents, currency: o.currency })),
      origin,
    );
  }

  if (command === "wallet") {
    const balanceCents = await getWalletBalance(customerId);
    return walletText(balanceCents, origin);
  }

  // notifications
  const db = await getStoreDb();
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
  return notificationsText(unread, items, origin);
}
