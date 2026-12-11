/**
 * VANTA GARAGE — admin creates a customer notification.
 * POST /api/store/admin/notifications
 * Body: { customerId?: number, title?: string, message?: string, type?: string, product?: ProductPayload, relatedProductId?: number, relatedOrderId?: string, imageUrl?: string }
 * If customerId is omitted, sends to all customers with notifications enabled.
 * Admin-gated via requireStoreAdmin.
 *
 * Product announcements send a `product` payload. The server builds the
 * Telegram caption (HTML, with two contact buttons) and the WhatsApp post
 * (WhatsApp formatting, with the DM line) from it, so both channels stay in step.
 *
 * Marketing notices (type "new_product" or "promotion") must carry an image.
 * The image goes out as a Telegram photo and is posted to the newsletter with
 * it. Without a usable image nothing is sent, so the customer never gets a bare
 * text announcement.
 */

import { NextRequest, NextResponse } from "next/server";
import { fail } from "@/lib/route";
import { getStoreDb } from "@/lib/store-db";
import { requireStoreAdmin } from "@/lib/store/auth";
import { broadcastToWhatsAppBot, sendNotification, sendTelegramAnnouncement } from "@/lib/store/notifications";
import type { AnnouncementDelivery } from "@/lib/store/notifications";
import { resolveAnnouncementImage } from "@/lib/store/announcements";
import {
  buildAnnouncementCaption,
  buildGeneralText,
  buildNewsletterText,
  deriveProductAnnouncement,
  dmShortLink,
  isMarketingNotice,
  promotionLive,
} from "@/lib/store/announcement-format";
import type { TelegramButtons } from "@/lib/store/announcement-format";
import { z } from "zod";

export const dynamic = "force-dynamic";

const productSchema = z.object({
  kind: z.enum(["new_product", "price_drop", "promotion"]),
  // Builds the newsletter's short DM link (/dm/<id>). Without it the post carries the full wa.me link.
  id: z.coerce.number().int().positive().optional(),
  name: z.string().trim().min(1).max(200),
  currency: z.string().trim().max(10).default("ZAR"),
  basePriceCents: z.coerce.number().int().min(0).max(100_000_000),
  discountPercent: z.coerce.number().int().min(0).max(90).default(0),
  discountMessage: z.string().trim().max(80).default(""),
  discountEndsAt: z.string().nullable().optional(),
  isSale: z.boolean().default(false),
  isPublished: z.boolean().default(true),
  options: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
  promotion: z
    .object({
      title: z.string().trim().max(200).default(""),
      code: z.string().trim().max(40).default(""),
      percent: z.coerce.number().int().min(1).max(90),
      isActive: z.boolean(),
      startsAt: z.string().nullable().optional(),
      endsAt: z.string().nullable().optional(),
    })
    .optional(),
});

const notificationSchema = z.object({
  customerId: z.coerce.number().int().positive().optional(),
  // Required for ordinary notices. Product announcements build their own title and message.
  title: z.string().min(1).max(200).optional(),
  message: z.string().min(1).max(1000).optional(),
  type: z.string().min(1).max(50).default("general"),
  product: productSchema.optional(),
  relatedProductId: z.coerce.number().int().positive().optional(),
  relatedOrderId: z.string().optional(),
  // Any form the admin UI can hold: relative upload path, data: URL or absolute URL.
  imageUrl: z.string().max(7_000_000).optional(),
});

/** Telegram allows ~30 messages/second overall; 10 per ~1.1s keeps a wide margin. */
const TELEGRAM_BATCH = 10;
const TELEGRAM_BATCH_PAUSE_MS = 1100;
/**
 * vercel.json caps API functions at 30s. Stop starting Telegram batches after
 * this budget and report the rest as notReached, so the admin sees the gap
 * instead of a function timeout.
 */
const TELEGRAM_BUDGET_MS = 22_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: NextRequest) {
  try {
    await requireStoreAdmin(request);

    const db = await getStoreDb();
    let parsed: unknown;
    try {
      parsed = await request.json();
    } catch {
      return fail({ status: 400, body: { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } } });
    }
    const body = notificationSchema.parse(parsed);

    // A product announcement is built from its product payload. Unpublished
    // products are never announced: customers could not open them.
    if (body.product && !body.product.isPublished) {
      return fail({
        status: 422,
        body: {
          error: { code: "NOT_PUBLISHED", message: "Publish the product before announcing it. Hidden products are not announced." },
        },
      });
    }
    const at = Date.now();
    if (body.product?.kind === "promotion") {
      const promo = body.product.promotion;
      if (!promo) {
        return fail({ status: 400, body: { error: { code: "INVALID_BODY", message: "A promotion announcement needs its promotion details." } } });
      }
      // Same rule as the store: only an active promotion inside its window is shown.
      const live = promotionLive(
        { ...promo, title: promo.title ?? "", code: promo.code ?? "", startsAt: promo.startsAt ?? null, endsAt: promo.endsAt ?? null },
        at,
      );
      if (!live) {
        return fail({
          status: 422,
          body: {
            error: {
              code: "PROMOTION_NOT_LIVE",
              message: "This promotion is not live right now (switched off, not started yet, or ended), so nothing was sent.",
            },
          },
        });
      }
    }
    const origin =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ?? new URL(request.url).origin;
    const dmLink = body.product?.id ? dmShortLink(origin, body.product.id) : undefined;
    const derived = body.product
      ? deriveProductAnnouncement(
          {
            ...body.product,
            discountEndsAt: body.product.discountEndsAt ?? null,
            promotion: body.product.promotion
              ? {
                  title: body.product.promotion.title ?? "",
                  code: body.product.promotion.code ?? "",
                  percent: body.product.promotion.percent,
                  isActive: body.product.promotion.isActive,
                  startsAt: body.product.promotion.startsAt ?? null,
                  endsAt: body.product.promotion.endsAt ?? null,
                }
              : null,
          },
          at,
          dmLink,
        )
      : null;
    if (!derived && (!body.title || !body.message)) {
      return fail({
        status: 400,
        body: { error: { code: "INVALID_BODY", message: "A title and message are required." } },
      });
    }
    const type = derived?.type ?? body.type;
    const title = derived?.title ?? body.title ?? "";
    const message = derived?.message ?? body.message ?? "";
    const marketing = isMarketingNotice(type);

    // Resolve the image before anything is written or sent: a marketing notice
    // without a usable image goes nowhere instead of going out as bare text.
    const image = marketing ? await resolveAnnouncementImage(body.imageUrl) : null;
    if (marketing && !image) {
      return fail({
        status: 422,
        body: {
          error: {
            code: "IMAGE_REQUIRED",
            message: "Attach a product image first. Customers and the newsletter get the photo with the announcement.",
          },
        },
      });
    }

    let targetCustomerIds: number[] = [];

    if (body.customerId) {
      targetCustomerIds = [body.customerId];
    } else {
      // Broadcasts honour the customer's notifications toggle for BOTH
      // channels — the in-app insert used to ignore it (only the
      // Telegram send checked), so opted-out customers still got
      // marketing rows in their bell.
      const result = await db.execute({
        sql: `SELECT c.id FROM vanta_customers c WHERE c.notifications_enabled = 1`,
        args: [],
      });
      targetCustomerIds = result.rows.map((row: Record<string, unknown>) => Number(row.id));
    }

    const now = new Date().toISOString();
    const created: number[] = [];

    const tgResult = await db.execute({
      sql: `SELECT c.id, p.platform_user_id FROM vanta_customers c
            LEFT JOIN vanta_platform_identities p ON p.customer_id = c.id AND p.platform = 'telegram'
            WHERE c.notifications_enabled = 1`,
      args: [],
    });
    const telegramCustomers = new Map<number, number | null>();
    for (const row of tgResult.rows as Record<string, unknown>[]) {
      telegramCustomers.set(Number(row.id), row.platform_user_id ? Number(row.platform_user_id) : null);
    }

    for (const customerId of targetCustomerIds) {
      const insert = await db.execute({
        sql: `INSERT INTO vanta_notifications (customer_id, type, title, message, is_read, related_product_id, related_order_id, created_at, updated_at)
              VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`,
        args: [
          customerId,
          type,
          title,
          message,
          body.relatedProductId ?? null,
          body.relatedOrderId ?? null,
          now,
          now,
        ],
      });
      created.push(Number(insert.lastInsertRowid));
    }

    // Telegram DMs, paced in small batches. Marketing notices are photos with a
    // caption; everything else stays a text message.
    const telegramTargets = targetCustomerIds
      .map((id) => telegramCustomers.get(id) ?? null)
      .filter((tgId): tgId is number => tgId !== null);

    const caption = marketing
      ? (derived?.caption ?? buildAnnouncementCaption({ type, title, message }))
      : null;
    const buttons: TelegramButtons | undefined = derived?.buttons;
    const generalText = marketing ? null : buildGeneralText({ title, message });

    const telegram = { photo: 0, textFallback: 0, text: 0, failed: 0, notReached: 0 };
    const startedAt = Date.now();
    const count = (outcome: AnnouncementDelivery | "text" | "failed") => {
      if (outcome === "photo") telegram.photo += 1;
      else if (outcome === "text-fallback") telegram.textFallback += 1;
      else if (outcome === "text") telegram.text += 1;
      else telegram.failed += 1;
    };

    for (let i = 0; i < telegramTargets.length; i += TELEGRAM_BATCH) {
      if (Date.now() - startedAt > TELEGRAM_BUDGET_MS) {
        telegram.notReached = telegramTargets.length - i;
        break;
      }
      const batch = telegramTargets.slice(i, i + TELEGRAM_BATCH);
      const outcomes = await Promise.all(
        batch.map(async (tgId): Promise<AnnouncementDelivery | "text" | "failed"> => {
          try {
            if (caption && image) return await sendTelegramAnnouncement(tgId, image, caption, buttons);
            return (await sendNotification(tgId, generalText ?? "")) ? "text" : "failed";
          } catch {
            return "failed";
          }
        }),
      );
      outcomes.forEach(count);
      if (i + TELEGRAM_BATCH < telegramTargets.length) await sleep(TELEGRAM_BATCH_PAUSE_MS);
    }

    // Newsletter: marketing notices only, always with the image.
    let newsletter: boolean | null = null;
    if (marketing && image) {
      const newsletterText = derived?.newsletterText ?? buildNewsletterText({ title, message });
      newsletter = await broadcastToWhatsAppBot(newsletterText, image);
    }

    return NextResponse.json({
      success: true,
      type,
      created,
      sentTo: targetCustomerIds.length,
      imageAttached: Boolean(image),
      telegram,
      newsletter,
    });
  } catch (err) {
    return fail(err);
  }
}
