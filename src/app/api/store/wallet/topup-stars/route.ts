/**
 * VANTA GARAGE — wallet top-up via Telegram Stars.
 * POST /api/store/wallet/topup-stars { amountCents } → a pending ledger row and
 * a Stars invoice link. The mini app opens the link with openInvoice(); the
 * webhook credits the wallet only from message.successful_payment (payload
 * "wt-<txnId>"), re-validated server-side, so nobody can credit a wallet from a
 * forged or foreign payment.
 */

import { fail, ok, readJson } from "@/lib/route";
import { requireStoreCustomer } from "@/lib/store/auth";
import { getStoreDb } from "@/lib/store-db";
import { createStarsInvoiceLink, starsForCents } from "@/lib/store/stars";
import { z } from "zod";

export const dynamic = "force-dynamic";

const TOPUP_MIN_CENTS = 1000; // R10
const TOPUP_MAX_CENTS = 100000; // R1000 per top-up
const STAR_MAX = 10000; // Telegram caps one Stars invoice at 10 000

const topupSchema = z.object({
  amountCents: z.coerce
    .number()
    .int()
    .min(TOPUP_MIN_CENTS, "Minimum top-up is R10")
    .max(TOPUP_MAX_CENTS, "Maximum top-up is R1000"),
});

function zar(cents: number): string {
  return `R ${(cents / 100).toFixed(2)}`;
}

export async function POST(request: Request) {
  try {
    const { customer } = await requireStoreCustomer(request);
    const body = topupSchema.parse(await readJson(request));

    const stars = starsForCents(body.amountCents);
    if (stars > STAR_MAX) {
      return fail({
        status: 400,
        body: {
          error: {
            code: "amount_too_large",
            message: "That top-up is too large to pay in one Stars invoice — top up a smaller amount.",
          },
        },
      });
    }

    const db = await getStoreDb();
    const now = new Date().toISOString();

    // The pending ledger row IS the top-up order: no payment, no balance. Its
    // id travels in the Stars invoice payload so the webhook finds it at
    // settlement.
    const inserted = await db.execute({
      sql: `INSERT INTO vanta_wallet_txns
              (customer_id, type, amount_cents, balance_after_cents, status, reference, note, created_at)
            VALUES (?, 'topup', ?, 0, 'pending', ?, ?, ?)`,
      args: [customer.id, body.amountCents, null, "Wallet top-up via Telegram Stars (awaiting payment)", now],
    });
    const txnId = inserted.lastInsertRowid;
    if (txnId === null) {
      return fail({ status: 500, body: { error: { code: "insert_failed", message: "Could not start the top-up." } } });
    }

    const invoiceUrl = await createStarsInvoiceLink({
      title: `Wallet top-up ${zar(body.amountCents)}`.slice(0, 32),
      description: `Add ${zar(body.amountCents)} of store credit to your CPM Store wallet.`,
      payload: `wt-${txnId}`,
      starAmount: stars,
    });

    return ok({ invoiceUrl, txnId: String(txnId), stars }, 201);
  } catch (err) {
    return fail(err);
  }
}