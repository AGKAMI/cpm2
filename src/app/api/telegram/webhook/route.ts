/**
 * VANTA GARAGE — Telegram bot webhook.
 * POST /api/telegram/webhook
 *
 * Receives updates from the Telegram Bot API (inline keyboard button
 * callbacks from the link verification gate). Sets the webhook via
 * setWebhook on first call or manually.
 */

import { NextRequest, NextResponse } from "next/server";
import { readJson } from "@/lib/route";
import { telegramBotToken } from "@/lib/telegram";
import { getStoreDb } from "@/lib/store-db";
import { getCustomerByPlatformIdentity, linkPlatformIdentity } from "@/lib/store/customers";
import { confirmPayment, getOrder } from "@/lib/store/checkout";
import { constantTimeEquals } from "@/lib/auth";
import { ensureSettlementRecords } from "@/lib/store/settlement.ts";
import { ledgerEntry } from "@/lib/store/ledger";
import { notifyCustomer } from "@/lib/store/notifications";
import { getCustomerTelegramId } from "@/lib/store/notifications";
import { answerPreCheckoutQuery, starsForCents } from "@/lib/store/stars";
import { getPendingTopup, creditWallet, completePendingTxn } from "@/lib/store/wallet";
import {
  commandToView,
  genericErrorText,
  parseBotCommand,
  parseMenuPress,
  parseCategoryPress,
  parseGamePress,
  parseProductPress,
  parseStarsPress,
  plainBackKeyboard,
  sanitizeKeyboard,
} from "@/lib/store/telegram-commands";
import { parseAccountPress, parseSectionPress } from "@/lib/store/telegram-shop";
import {
  renderAccountType,
  renderCategoryProducts,
  renderGameSections,
  renderSection,
  renderProduct,
  renderScreen,
  setOrderUpdates,
  startStarsPayment,
  unknownCommandScreen,
  type BotScreen,
} from "@/lib/store/telegram-command-handler";
import { siteUrl } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Answer a callback_query to remove the "loading" state on the button. */
async function answerCallbackQuery(token: string, callbackQueryId: string, text?: string): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callback_query_id: callbackQueryId,
        ...(text ? { text, show_alert: false } : {}),
      }),
    });
  } catch {
    // Non-fatal
  }
}

/** Replace a sent message's text + keyboard (retire a callback keyboard). */
async function editMessageText(
  token: string,
  chatId: number | string,
  messageId: number,
  text: string,
): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [] },
      }),
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Update a screen in place. Text screens edit the message text; product cards
 * (photo messages) edit the caption. Returns false when Telegram refuses the
 * edit, so the caller can send the screen as a new message instead.
 */
async function editScreen(
  token: string,
  chatId: number | string,
  messageId: number,
  screen: BotScreen,
  privateChat = true,
): Promise<boolean> {
  try {
    const keyboard = { inline_keyboard: sanitizeKeyboard(screen.keyboard, privateChat) };
    // A photo screen swaps the picture too, not just the caption. Editing only
    // the caption left the previous screen's picture (the welcome banner) on
    // every photo screen, such as CPM 2's collage.
    const request = screen.photoUrl
      ? {
          method: "editMessageMedia",
          body: {
            chat_id: chatId,
            message_id: messageId,
            media: { type: "photo", media: screen.photoUrl, caption: screen.text, parse_mode: "HTML" },
            reply_markup: keyboard,
          },
        }
      : {
          method: "editMessageText",
          body: {
            chat_id: chatId,
            message_id: messageId,
            text: screen.text,
            parse_mode: "HTML",
            disable_web_page_preview: true,
            reply_markup: keyboard,
          },
        };
    const res = await fetch(`https://api.telegram.org/bot${token}/${request.method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request.body),
    });
    if (res.ok) return true;
    // Tapping a button that changes nothing (e.g. "Turn on" when already on)
    // makes Telegram refuse with "message is not modified". The screen is
    // already right, so that is success, not a reason to send a copy.
    const payload = (await res.json().catch(() => null)) as { description?: string } | null;
    return (payload?.description ?? "").includes("message is not modified");
  } catch {
    return false;
  }
}

/** Delete a message the bot sent earlier (the screen it has replaced). Best effort. */
async function deleteMessage(token: string, chatId: number | string, messageId: number): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId }),
    });
  } catch {
    // Old messages may already be gone; that is fine.
  }
}

/**
 * Show a screen in reply to a button. Same kind of message (text to text,
 * photo to photo) is edited in place. Switching kind (a text list to a product
 * card, or back) sends the new screen and removes the old one.
 */
async function showScreen(
  token: string,
  chatId: number | string,
  current: { message_id?: number; photo?: unknown } | undefined,
  screen: BotScreen,
  privateChat = true,
): Promise<void> {
  const messageId = current?.message_id;
  const sameKind = Boolean(current?.photo) === Boolean(screen.photoUrl);
  if (messageId !== undefined && sameKind && (await editScreen(token, chatId, messageId, screen, privateChat))) return;
  await sendScreen(token, chatId, screen, privateChat);
  if (messageId !== undefined) await deleteMessage(token, chatId, messageId);
}

/**
 * Send a screen as a new message with its buttons. A product card goes as a
 * photo. If Telegram refuses a message (a button or photo it cannot accept),
 * send the text alone so the user still gets an answer.
 */
async function sendScreen(
  token: string,
  chatId: number | string,
  screen: BotScreen,
  privateChat = true,
): Promise<void> {
  const keyboard = sanitizeKeyboard(screen.keyboard, privateChat);
  const markup = keyboard.length > 0 ? { inline_keyboard: keyboard } : undefined;
  const postText = async (withMarkup: boolean) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: screen.text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...(withMarkup && markup ? { reply_markup: markup } : {}),
      }),
    });
    return res.ok;
  };
  try {
    if (screen.photoUrl) {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          photo: screen.photoUrl,
          caption: screen.text,
          parse_mode: "HTML",
          ...(markup ? { reply_markup: markup } : {}),
        }),
      });
      if (res.ok) return;
      console.error("Product photo refused; sending the card as text.");
    }
    if (await postText(true)) return;
    console.error("Bot screen refused with buttons; sending text only.");
    await postText(false);
  } catch (err) {
    console.error("Bot screen send failed:", err);
  }
}

/** Send a follow-up message to the user after they click a button. */
async function sendFollowup(token: string, chatId: number | string, text: string): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // Non-fatal
  }
}

export async function POST(request: NextRequest) {
  try {
    // Authenticate the caller as TELEGRAM, not as anyone who found the URL.
    // The webhook is registered with a secret_token; Telegram replays it in
    // this header on every update. When TELEGRAM_WEBHOOK_SECRET is configured,
    // a missing or wrong value is refused — without this check anyone could
    // POST a fabricated successful_payment and mark an order paid.
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    // Fail closed. An unconfigured secret used to skip the check entirely,
    // leaving the payment-settlement endpoint open to any forged update.
    // scripts/set-webhook-secret.mjs registers the same value with Telegram.
    if (!secret) {
      console.error("TELEGRAM_WEBHOOK_SECRET is not configured — refusing Telegram updates.");
      return NextResponse.json({ error: { code: "WEBHOOK_NOT_CONFIGURED" } }, { status: 503 });
    }
    const provided = request.headers.get("x-telegram-bot-api-secret-token") ?? "";
    if (!constantTimeEquals(provided, secret)) {
      return NextResponse.json({ error: { code: "WEBHOOK_FORBIDDEN" } }, { status: 403 });
    }
    const body = (await readJson(request)) as Record<string, unknown>;
    const token = telegramBotToken();
    if (!token) {
      return NextResponse.json({ error: { code: "BOT_NOT_CONFIGURED" } }, { status: 500 });
    }

    // Handle callback_query from inline keyboard buttons
    if (body.callback_query) {
      const { id: callbackQueryId, data, from, message } = body.callback_query as { id: string; data: string; from: { id: number }; message: { chat: { id: number } } };
      const chatId = message?.chat?.id ?? from.id;

      await answerCallbackQuery(token, callbackQueryId);

      // --- Main menu, in-chat screens (m:<view>, m:notif:on|off), product cards (p:<id>:<qty>) ---
      const press = data ? parseMenuPress(data) : null;
      const productPress = data ? parseProductPress(data) : null;
      if (data && /^(m|p|g|c|s|k|a):/.test(data)) {
        const callbackMessage = (body.callback_query as {
          message?: { message_id?: number; chat?: { type?: string }; photo?: unknown };
        }).message;
        const userId = String(from.id);
        const origin = siteUrl();
        // With no message attached, the button's chat is the user's own private chat.
        const isPrivate = callbackMessage ? callbackMessage.chat?.type === "private" : true;
        const gamePress = data ? parseGamePress(data) : null;
        const sectionPress = data ? parseSectionPress(data) : null;
        const accountPress = data ? parseAccountPress(data) : null;
        const categoryPress = data ? parseCategoryPress(data) : null;
        const starsPress = data ? parseStarsPress(data) : null;
        if (gamePress || sectionPress || accountPress || categoryPress) {
          // Shop navigation: game → section → account type or category → products.
          try {
            const screen = gamePress
              ? await renderGameSections(gamePress, origin)
              : sectionPress
                ? await renderSection(sectionPress.game, sectionPress.section, sectionPress.page, origin)
                : accountPress
                  ? await renderAccountType(accountPress.game, accountPress.slug, accountPress.page, origin)
                  : await renderCategoryProducts(categoryPress!.game, categoryPress!.categoryId, categoryPress!.page, origin);
            await showScreen(token, chatId, callbackMessage, screen, isPrivate);
          } catch (err) {
            console.error("Bot shop screen failed:", err);
            await sendScreen(token, chatId, { text: genericErrorText(), keyboard: plainBackKeyboard() }, isPrivate);
          }
          return NextResponse.json({ ok: true });
        }
        if (starsPress) {
          // Pay with Stars: a new message with the Pay button, so the product card stays in the chat.
          try {
            const screen = await startStarsPayment(userId, starsPress.productId, starsPress.quantity, origin, isPrivate);
            await sendScreen(token, chatId, screen, isPrivate);
          } catch (err) {
            console.error("Bot Stars payment failed:", err);
            await sendScreen(token, chatId, { text: genericErrorText(), keyboard: plainBackKeyboard() }, isPrivate);
          }
          return NextResponse.json({ ok: true });
        }
        if (productPress) {
          try {
            const screen = await renderProduct(productPress.productId, productPress.quantity, origin);
            await showScreen(token, chatId, callbackMessage, screen, isPrivate);
          } catch (err) {
            console.error("Bot product card failed:", err);
            await sendScreen(token, chatId, { text: genericErrorText(), keyboard: plainBackKeyboard() }, isPrivate);
          }
          return NextResponse.json({ ok: true });
        }
        if (!press) {
          return NextResponse.json({ ok: true });
        }
        try {
          const screen = press.action
            ? await setOrderUpdates(userId, press.action === "on", origin, isPrivate)
            : await renderScreen(press.view, userId, origin, isPrivate);
          await showScreen(token, chatId, callbackMessage, screen, isPrivate);
        } catch (err) {
          // Log the detail; the user gets a plain message, and Telegram is
          // answered with 200 so it does not resend the tap.
          console.error("Bot menu screen failed:", err);
          await sendScreen(token, chatId, { text: genericErrorText(), keyboard: plainBackKeyboard() }, isPrivate);
        }
        return NextResponse.json({ ok: true });
      }

      const yesPrefix = "tg_verify_yes_";
      const noPrefix = "tg_verify_no_";
      const deliveryConfirmPrefix = "tg_delivery_confirm_";

      if (data && data.startsWith(yesPrefix)) {
        const verificationId = Number(data.slice(yesPrefix.length));
        const db = await getStoreDb();

        const result = await db.execute({
          sql: `SELECT status, customer_id, telegram_user_id, expires_at
                FROM vanta_telegram_verifications
                WHERE id = ?`,
          args: [verificationId],
        });

        if (result.rows.length > 0) {
          const row = result.rows[0];
          // Proof of possession: only the Telegram id the DM was sent to may
          // confirm it. Inline keyboards can be forwarded, and callback_data
          // ids are sequential — without this a third party could claim the
          // link. The generated verification_code is not exposed in the DM.
          if (String(from?.id ?? "") !== String(row.telegram_user_id)) {
            await sendFollowup(token, chatId, "⚠️ This verification belongs to a different Telegram account.");
            return NextResponse.json({ ok: true });
          }
          const now = new Date();
          if (String(row.status) === "pending" && new Date(String(row.expires_at)) > now) {
            // Never steal an id that has since been bound to another customer.
            const holder = await getCustomerByPlatformIdentity("telegram", String(row.telegram_user_id));
            if (holder && holder.customer.id !== Number(row.customer_id)) {
              await sendFollowup(token, chatId, "⚠️ This Telegram ID is already linked to another store account.");
              return NextResponse.json({ ok: true });
            }

            await db.execute({
              sql: `UPDATE vanta_telegram_verifications SET status = 'confirmed', confirmed_at = ? WHERE id = ?`,
              args: [now.toISOString(), verificationId],
            });

            const customerId = Number(row.customer_id);
            await linkPlatformIdentity(customerId, "telegram", String(row.telegram_user_id), "");

            await sendFollowup(token, chatId, `✅ <b>Linked!</b> Your Telegram ID <code>${row.telegram_user_id}</code> is now linked to your VANTA GARAGE web account.`);
            return NextResponse.json({ ok: true });
          } else {
            await sendFollowup(token, chatId, "⏰ <b>Expired.</b> This verification request has already expired. Start a new link from the store profile page.");
            return NextResponse.json({ ok: true });
          }
        }
      } else if (data && data.startsWith(noPrefix)) {
        const verificationId = Number(data.slice(noPrefix.length));
        const db = await getStoreDb();
        const pending = await db.execute({
          sql: `SELECT telegram_user_id FROM vanta_telegram_verifications WHERE id = ?`,
          args: [verificationId],
        });
        if (
          pending.rows.length === 0 ||
          String(pending.rows[0].telegram_user_id) !== String(from?.id ?? "")
        ) {
          await sendFollowup(token, chatId, "⚠️ This verification belongs to a different Telegram account.");
          return NextResponse.json({ ok: true });
        }

        await db.execute({
          sql: `UPDATE vanta_telegram_verifications SET status = 'rejected' WHERE id = ?`,
          args: [verificationId],
        });

        await sendFollowup(token, chatId, "❌ <b>Rejected.</b> The link request was cancelled. No Telegram ID was linked to any account.");
        return NextResponse.json({ ok: true });
      } else if (data && data.startsWith(deliveryConfirmPrefix)) {
        const orderId = data.slice(deliveryConfirmPrefix.length);
        const db = await getStoreDb();
        const order = await getOrder(orderId);
        if (!order) {
          await answerCallbackQuery(token, callbackQueryId, "Order not found.");
          return NextResponse.json({ ok: true });
        }
        const telegramId = await getCustomerTelegramId(order.customerId);
        if (!telegramId || String(telegramId) !== String(from.id)) {
          await answerCallbackQuery(token, callbackQueryId, "This delivery isn't yours to confirm.");
          return NextResponse.json({ ok: true });
        }
        if (order.paymentState !== "verified") {
          await answerCallbackQuery(token, callbackQueryId, "Payment isn't verified yet.");
          return NextResponse.json({ ok: true });
        }
        if (order.deliveryState !== "scheduled" && order.deliveryState !== "in_progress") {
          await answerCallbackQuery(token, callbackQueryId, "No active delivery to confirm.");
          return NextResponse.json({ ok: true });
        }
        await db.execute({
          sql: `UPDATE vanta_orders SET delivery_state = 'completed', order_state = 'completed', updated_at = ? WHERE id = ?`,
          args: [new Date().toISOString(), orderId],
        });
        await ledgerEntry({
          orderId,
          type: "adjustment",
          amountCents: order.amountCents,
          currency: order.currency,
          relatedPaymentId: "",
        });
        await answerCallbackQuery(token, callbackQueryId, "Delivery confirmed ✓ — thanks!");
        await editMessageText(
          token,
          chatId,
          (message as unknown as { message_id: number }).message_id,
          `✅ <b>Delivery confirmed</b>\n\nOrder ${order.id} — ${order.inGameName} — marked delivered.`,
        );
        return NextResponse.json({ ok: true });
      }
    }

    // --- Telegram Stars payments (digital goods, currency XTR) ---
    // 1) Pre-checkout gate: Telegram demands an answer within 10 seconds.
    //    Re-validate the order server-side; only Stars invoices we created.
    if (body.pre_checkout_query) {
      const pq = body.pre_checkout_query as {
        id: string;
        from: { id: number };
        currency: string;
        total_amount: number;
        invoice_payload: string;
      };
      try {
        const pqPayload = String(pq.invoice_payload ?? "");
        if (pqPayload.startsWith("wt-")) {
          const topup = /^\d+$/.test(pqPayload.slice(3)) ? await getPendingTopup(Number(pqPayload.slice(3))) : null;
          const expected = topup ? starsForCents(topup.txn.amountCents) : null;
          const cid = topup ? await getCustomerTelegramId(Number(topup.txn.customerId)) : null;
          const ok = Boolean(
            topup && topup.txn.status === "pending" &&
              pq.currency === "XTR" && expected !== null &&
              Number(pq.total_amount) === expected &&
              cid !== null && String(cid) === String(pq.from?.id ?? ""),
          );
          await answerPreCheckoutQuery(pq.id, ok, ok ? undefined : "This top-up is no longer available - start a new one.");
          return NextResponse.json({ ok: true });
        }
        const order = pq.invoice_payload ? await getOrder(String(pq.invoice_payload)) : null;
        const expected = order ? starsForCents(order.amountCents) : null;
        // The buyer must be the customer this invoice was created for. Without
        // this, anybody holding a link to someone else's unpaid Stars invoice
        // could get Telegram to approve their own payment, then have the
        // settlement refused — leaving them charged for an order they don't get.
        const customerTgId = order ? await getCustomerTelegramId(order.customerId) : null;
        const ok = Boolean(
          order &&
            order.paymentMethod === "stars" &&
            order.paymentState !== "verified" &&
            pq.currency === "XTR" &&
            expected !== null &&
            Number(pq.total_amount) === expected &&
            customerTgId !== null &&
            String(customerTgId) === String(pq.from?.id ?? ""),
        );
        await answerPreCheckoutQuery(
          pq.id,
          ok,
          ok ? undefined : "This order is no longer available — start a new checkout.",
        );
      } catch (err) {
        console.error("pre_checkout_query handling failed:", err);
        // Answer with an error so the user's Stars are never charged on a
        // server-side failure.
        await answerPreCheckoutQuery(pq.id, false, "Checkout is temporarily unavailable. Try again.");
      }
      return NextResponse.json({ ok: true });
    }

    // 2) Settlement: message.successful_payment is the ONLY proof of payment.
    //    Never trust the client; mark the order paid only from this update.
    const message = body.message as {
      from?: { id: number };
      successful_payment?: {
        invoice_payload: string;
        telegram_payment_charge_id: string;
        total_amount: number;
        currency: string;
      };
    } | undefined;
    if (message?.successful_payment) {
      const sp = message.successful_payment;
      const spPayload = String(sp.invoice_payload ?? "");
      if (spPayload.startsWith("wt-")) {
        const topup = /^\d+$/.test(spPayload.slice(3)) ? await getPendingTopup(Number(spPayload.slice(3))) : null;
        const expected = topup ? starsForCents(topup.txn.amountCents) : null;
        const cid = topup ? await getCustomerTelegramId(Number(topup.txn.customerId)) : null;
        const settleOk = Boolean(
          topup && topup.txn.status === "pending" &&
            String(sp.currency ?? "") === "XTR" && expected !== null &&
            Number(sp.total_amount) === expected &&
            cid !== null && String(cid) === String(message.from?.id ?? ""),
        );
        if (settleOk && topup) {
          await creditWallet({
            customerId: topup.txn.customerId,
            amountCents: topup.txn.amountCents,
            type: "topup",
            reference: String(sp.telegram_payment_charge_id ?? spPayload),
            note: "Wallet top-up (Telegram Stars)",
          });
          await completePendingTxn(topup.txn.id).catch(() => {});
        } else if (topup) {
          console.error(`Stars top-up settlement refused for ${spPayload}: currency=${sp.currency} amount=${sp.total_amount} expected=${expected}`);
        }
        return NextResponse.json({ ok: true });
      }
      const orderId = String(sp.invoice_payload ?? "");
      const order = orderId ? await getOrder(orderId) : null;
      // Everything the pre_checkout gate re-validates must ALSO hold at
      // settlement: this update is the only proof of payment, so an order we
      // never invoiced, a non-XTR currency, an amount that does not match the
      // order, or a payer who is not the order's customer must never settle.
      const expectedStars = order ? starsForCents(order.amountCents) : null;
      const customerTgId = order ? await getCustomerTelegramId(order.customerId) : null;
      const settled =
        order !== null &&
        order.paymentMethod === "stars" &&
        order.paymentState !== "verified" &&
        String(sp.currency ?? "") === "XTR" &&
        expectedStars !== null &&
        Number(sp.total_amount) === expectedStars &&
        customerTgId !== null &&
        String(customerTgId) === String(message.from?.id ?? "");
      if (settled && order) {
        // The shared race-safe path: flips state with a conditional UPDATE and
        // deducts stock exactly once. Calling updatePaymentState directly (as
        // before) skipped confirmStockDeduction entirely.
        await confirmPayment(order.id);
        await ensureSettlementRecords({
          order,
          provider: "telegram_stars",
          providerRef: String(sp.telegram_payment_charge_id ?? ""),
        });
        notifyCustomer(order.customerId, "payment_confirmed_payfast", {
          id: order.id,
          productId: order.productId,
          amountCents: order.amountCents,
          currency: order.currency,
          inGameName: order.inGameName,
          playerId: order.playerId,
        }).catch((err) => console.error("Stars notification failed:", err));
      } else if (order) {
        console.error(
          `Stars settlement refused for ${order.id}: currency=${sp.currency} amount=${sp.total_amount} expected=${expectedStars} payer=${message.from?.id} customer=${customerTgId}`,
        );
      }
      return NextResponse.json({ ok: true });
    }

    // --- Text commands (/start, /help, /shop, /orders, ...) ---
    // Payments and button presses returned above. Text that is not a command
    // is ignored.
    const textMessage = body.message as { text?: string; chat?: { id: number; type?: string }; from?: { id: number } } | undefined;
    const command = textMessage?.text ? parseBotCommand(textMessage.text) : null;
    if (textMessage?.chat && command !== null) {
      const origin = siteUrl();
      // Account screens only in a private chat. Anything else (group, channel,
      // or an unknown type) counts as shared, so the account data stays hidden.
      const isPrivate = textMessage.chat.type === "private";
      const view = commandToView(command);
      try {
        const screen: BotScreen = view
          ? await renderScreen(view, String(textMessage.from?.id ?? ""), origin, isPrivate)
          : unknownCommandScreen(origin);
        await sendScreen(token, textMessage.chat.id, screen, isPrivate);
      } catch (err) {
        console.error("Bot command failed:", err);
        await sendScreen(token, textMessage.chat.id, { text: genericErrorText(), keyboard: plainBackKeyboard() }, isPrivate);
      }
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    // Keep the detail in server logs: Telegram may retry, and a public error
    // body should never echo internal SQL/webhook strings back to the caller.
    console.error("Webhook error:", err);
    return NextResponse.json(
      { error: { code: "WEBHOOK_FAILED", message: "Webhook processing failed." } },
      { status: 500 },
    );
  }
}
