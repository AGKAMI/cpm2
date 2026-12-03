/**
 * VANTA GARAGE — admin creates a customer notification.
 * POST /api/store/admin/notifications
 * Body: { customerId?: number, title: string, message: string, type?: string, relatedProductId?: number, relatedOrderId?: string, imageUrl?: string }
 * If customerId is omitted, sends to all customers with notifications enabled.
 * Admin-gated via requireStoreAdmin.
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
  isMarketingNotice,
} from "@/lib/store/announcement-format";
import { z } from "zod";

export const dynamic = "force-dynamic";

const notificationSchema = z.object({
  customerId: z.coerce.number().int().positive().optional(),
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(1000),
  type: z.string().min(1).max(50).default("general"),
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
    const marketing = isMarketingNotice(body.type);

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
          body.type,
          body.title,
          body.message,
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
      ? buildAnnouncementCaption({ type: body.type, title: body.title, message: body.message })
      : null;
    const generalText = marketing ? null : buildGeneralText({ title: body.title, message: body.message });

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
            if (caption && image) return await sendTelegramAnnouncement(tgId, image, caption);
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
      newsletter = await broadcastToWhatsAppBot(buildNewsletterText({ title: body.title, message: body.message }), image);
    }

    return NextResponse.json({
      success: true,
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
