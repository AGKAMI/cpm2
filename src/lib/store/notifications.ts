/**
 * VANTA GARAGE — Telegram notifications.
 * Sends order status updates and admin promotion notices via Telegram Bot API.
 * All messages use box-drawing and special unicode characters.
 */

import { getStoreDb } from "@/lib/store-db";
import { telegramBotToken } from "@/lib/telegram";
import { getOrder } from "@/lib/store/checkout";
import { siteUrl } from "@/lib/site";
import { escapeHtml } from "@/lib/store/announcement-format";
import type { TelegramButtons } from "@/lib/store/announcement-format";

export type OrderEvent =
  | "payment_verified"
  | "payment_rejected"
  | "payment_confirmed_payfast"
  | "delivery_scheduled"
  | "delivery_verified"
  | "order_cancelled"
  | "new_product"
  | "promotion"
  | "admin_promoted";

interface TelegramMessage {
  chat_id: number;
  text: string;
  parse_mode?: "HTML" | "Markdown";
  disable_web_page_preview?: boolean;
  reply_markup?: {
    inline_keyboard: Array<{
      text: string;
      url?: string;
      web_app?: { url: string };
    }[]>;
  };
}

/** WhatsApp channel (newsletter) JID for broadcasting notifications. */
// Vanta Garage newsletter. This is the raw invite code from
// whatsapp.com/channel/0029Vb9MVBOGpLHVobbY3e0s — NOT a JID. An invite code
// with '@newsletter' appended is not a real JID and silently never delivers;
// the KAMI-Bot webhook resolves the code to the live channel JID at send time.
const WHATSAPP_CHANNEL_ID = "0029Vb9MVBOGpLHVobbY3e0s";

/** KAMI-Bot webhook URL on bot-hosting.net — set via env in Vercel/dashboard. */
const VANTA_WHATSAPP_WEBHOOK_URL = process.env.VANTA_WHATSAPP_WEBHOOK_URL || "";
const VANTA_WHATSAPP_WEBHOOK_SECRET = process.env.VANTA_WHATSAPP_WEBHOOK_SECRET || "";

/** Canonical origin for links inside notifications (order deep links). */
const SITE_ORIGIN = siteUrl();

/** Post to the newsletter via the KAMI-Bot webhook. Resolves true only when the bot accepted it. */
export async function broadcastToWhatsAppBot(text: string, imageUrl?: string): Promise<boolean> {
  if (!VANTA_WHATSAPP_WEBHOOK_URL) {
    console.warn("VANTA_WHATSAPP_WEBHOOK_URL not set — skipping WhatsApp bot broadcast");
    return false;
  }
  try {
    const res = await fetch(VANTA_WHATSAPP_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(VANTA_WHATSAPP_WEBHOOK_SECRET
          ? { Authorization: `Bearer ${VANTA_WHATSAPP_WEBHOOK_SECRET}` }
          : {}),
      },
      body: JSON.stringify({
        message: text,
        jid: WHATSAPP_CHANNEL_ID,
        // The bot's handler reads `imageUrl` (its own cpm2shop flow sends photos
        // that way); `image` is kept for compatibility with the earlier payload.
        // Both carry the same public URL; an unread key is ignored.
        ...(imageUrl ? { imageUrl, image: imageUrl } : {}),
      }),
    });
    if (!res.ok) {
      console.warn("WhatsApp bot broadcast failed:", res.status);
      return false;
    }
    return true;
  } catch {
    // Don't fail the Telegram notification if WhatsApp bot is down
    return false;
  }
}

async function sendTelegramMessage(message: TelegramMessage): Promise<boolean> {
  const token = telegramBotToken();
  if (!token) {
    console.warn("TELEGRAM_BOT_TOKEN not configured, skipping notification");
    return false;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(message),
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      console.error("Telegram sendMessage failed:", res.status, error);
      return false;
    }

    return true;
  } catch (err) {
    console.error("Telegram sendMessage error:", err);
    return false;
  }
}

export async function sendNotification(chatId: number | string, text: string): Promise<boolean> {
  return sendTelegramMessage({ chat_id: Number(chatId), text, parse_mode: "HTML", disable_web_page_preview: true });
}

/**
 * One Bot API call. A rate-limit (429) is retried once after Telegram's
 * retry_after, so a burst of announcements does not silently drop customers.
 */
async function callTelegram(method: string, body: Record<string, unknown>): Promise<boolean> {
  const token = telegramBotToken();
  if (!token) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return true;
      if (res.status === 429 && attempt === 0) {
        const data = (await res.json().catch(() => ({}))) as { parameters?: { retry_after?: number } };
        const waitSeconds = Math.min(Math.max(Number(data.parameters?.retry_after ?? 1), 1), 10);
        await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000));
        continue;
      }
      console.error(`Telegram ${method} failed:`, res.status);
      return false;
    } catch (err) {
      console.error(`Telegram ${method} error:`, err);
      return false;
    }
  }
  return false;
}

export type AnnouncementDelivery = "photo" | "text-fallback" | "failed";

/**
 * Send a marketing notice WITH its product image as a Telegram photo. If
 * Telegram refuses the image (format, size, unreachable URL), the caption still
 * goes out with the image link so the customer is not left with nothing; the
 * caller counts that case separately so it is visible.
 */
export async function sendTelegramAnnouncement(
  chatId: number,
  imageUrl: string,
  caption: string,
  buttons?: TelegramButtons,
): Promise<AnnouncementDelivery> {
  if (
    await callTelegram("sendPhoto", {
      chat_id: chatId,
      photo: imageUrl,
      caption,
      parse_mode: "HTML",
      reply_markup: buttons,
    })
  ) {
    return "photo";
  }
  const fallback = `${caption}\n\n${escapeHtml(imageUrl)}`;
  const sent = await callTelegram("sendMessage", {
    chat_id: chatId,
    text: fallback,
    parse_mode: "HTML",
    disable_web_page_preview: false,
    reply_markup: buttons,
  });
  return sent ? "text-fallback" : "failed";
}

function formatPrice(cents: number, currency = "ZAR") {
  return new Intl.NumberFormat("en-ZA", { style: "currency", currency }).format(cents / 100);
}

function header(title: string): string {
  const line = "═".repeat(title.length);
  return `${line}\n${title}\n${line}\n\n`;
}

function formatMessage(event: OrderEvent, order: {
  id: string;
  inGameName: string;
  playerId: string;
  productName: string;
  amountCents: number;
  currency: string;
  evidenceUrl?: string;
  reason?: string;
}): string {
  switch (event) {
    case "payment_verified":
      return (
        header("PAYMENT VERIFIED") +
        `✦ Payment Verified ✦\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n` +
        `▸ ${formatPrice(order.amountCents, order.currency)}\n\n` +
        `▶ Confirmed. Being prepared for delivery.`
      );

    case "payment_rejected":
      return (
        header("PAYMENT REJECTED") +
        `✗ Payment Rejected ✗\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n` +
        `▸ ${order.reason || "Payment proof not valid or not received"}\n\n` +
        `▶ Stock released. Try again or contact support.`
      );

    case "payment_confirmed_payfast":
      return (
        header("PAYMENT CONFIRMED") +
        `✦ Payment Confirmed ✦\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n` +
        `▸ ${formatPrice(order.amountCents, order.currency)}\n\n` +
        `▶ Confirmed. Being prepared for delivery.`
      );

    case "delivery_scheduled":
      return (
        header("DELIVERY SCHEDULED") +
        `▸ Delivery Scheduled ▸\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n\n` +
        `▶ We'll contact you in-game to arrange handoff.`
      );

    case "delivery_verified":
      return (
        header("DELIVERY COMPLETE") +
        `✦ Delivery Complete ✦\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n\n` +
        `▶ Enjoy your new ride!`
      );

    case "order_cancelled":
      return (
        header("ORDER CANCELLED") +
        `✗ Order Cancelled ✗\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n` +
        `▸ ${order.reason || "Payment expired or rejected"}\n\n` +
        `▶ Questions? Contact support.`
      );

    case "new_product":
      return (
        header("NEW VEHICLE") +
        `✦ New Vehicle Added ✦\n` +
        `▸ ${order.productName}\n` +
        `▸ Order: ${order.id}\n\n` +
        `▶ Browse the store.`
      );

    case "promotion":
      return (
        header("NEW PROMOTION") +
        `▸ ${order.productName}\n` +
        `${order.reason ? `▸ ${order.reason}\n` : ``}` +
        `\n` +
        `▶ Check it out in the store!`
      );

    case "admin_promoted":
      return (
        header("ADMIN PROMOTED") +
        `✦ You are now an Admin ✦\n` +
        `▸ Add & edit vehicles\n` +
        `▸ Control pricing & stock\n` +
        `▸ Verify orders & payments\n` +
        `▸ Create promotions\n\n` +
        `▶ Log in to the admin panel.`
      );

    default:
      return `Order update: ${order.id}`;
  }
}

export async function getCustomerTelegramId(customerId: number): Promise<number | null> {
  const db = await getStoreDb();
  const result = await db.execute({
    sql: `SELECT platform_user_id FROM vanta_platform_identities WHERE customer_id = ? AND platform = 'telegram' LIMIT 1`,
    args: [customerId],
  });
  if (result.rows.length === 0) return null;
  return Number(result.rows[0].platform_user_id);
}

async function getCustomerNotificationsEnabled(customerId: number): Promise<boolean> {
  const db = await getStoreDb();
  const result = await db.execute({
    sql: `SELECT notifications_enabled FROM vanta_customers WHERE id = ? LIMIT 1`,
    args: [customerId],
  });
  if (result.rows.length === 0) return true; // default enabled
  return Number(result.rows[0].notifications_enabled ?? 1) === 1;
}

async function getProductName(productId: number): Promise<string> {
  const db = await getStoreDb();
  const result = await db.execute({
    sql: `SELECT name FROM vanta_products WHERE id = ? LIMIT 1`,
    args: [productId],
  });
  if (result.rows.length === 0) return "Unknown Vehicle";
  return String(result.rows[0].name ?? "Unknown Vehicle");
}

export async function notifyCustomer(
  customerId: number,
  event: OrderEvent,
  order: {
    id: string;
    productId: number;
    amountCents: number;
    currency: string;
    inGameName: string;
    playerId: string;
    deliveryState?: string;
    evidenceUrl?: string;
    reason?: string;
  }
): Promise<void> {
  // Check if notifications are enabled
  const enabled = await getCustomerNotificationsEnabled(customerId);
  if (!enabled) return;

  // Get Telegram ID
  const telegramId = await getCustomerTelegramId(customerId);
  if (!telegramId) return; // No linked Telegram account

  // Get product name
  const productName = await getProductName(order.productId);

  // Fetch the live order so we know its delivery state (call sites may not pass it).
  const liveOrder = await getOrder(order.id);
  const deliveryState = liveOrder?.deliveryState ?? order.deliveryState;

  // Build and send Telegram DM to customer, with quick-action buttons so they
  // can open or confirm their order straight from the notification.
  const message = formatMessage(event, { ...order, productName });
  const showConfirm = !!order.id && (deliveryState === "scheduled" || deliveryState === "in_progress");
  // This DM is a private chat, so "View Order" opens the Mini App and the
  // customer stays in Telegram. Telegram rejects non-https buttons, so the
  // button is left out when the site URL is not https (local development).
  const orderUrl = `${SITE_ORIGIN}/store/orders/${order.id}`;
  const viewOrder = orderUrl.startsWith("https://") ? [{ text: "View Order", web_app: { url: orderUrl } }] : [];
  const replyMarkup =
    order.id
      ? {
          inline_keyboard: [
            ...(viewOrder.length ? [viewOrder] : []),
            ...(showConfirm ? [[{ text: "Confirm Delivery", callback_data: `tg_delivery_confirm_${order.id}` }]] : []),
          ],
        }
      : undefined;
  await sendTelegramMessage({
    chat_id: telegramId,
    text: message,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
  // Broadcast marketing events to WhatsApp channel (new vehicle, new promotion)
  // Order/payment/delivery updates stay as Telegram DMs only — channel is for marketing
  if (event === "new_product" || event === "promotion") {
    await broadcastToWhatsAppBot(message);
  }
}

/** Notify a Telegram user that they've been promoted to admin. */
export async function notifyAdminPromoted(telegramUserId: number, promotedBy: string): Promise<void> {
  const message = formatMessage("admin_promoted", {
    id: "",
    inGameName: promotedBy,
    playerId: "",
    productName: "",
    amountCents: 0,
    currency: "ZAR",
  });
  await sendTelegramMessage({
    chat_id: telegramUserId,
    text: message,
    parse_mode: "HTML",
    disable_web_page_preview: true,
  });
  // Admin promotion is a staff DM — channel is for marketing only
}
