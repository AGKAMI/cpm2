/***
 * VANTA GARAGE — admin advance order state.
 * PATCH /api/store/admin/orders/[id]/state
 * Admin-gated via requireStoreAdmin.
 * Advances order_state one step forward through the ORDER_LIFECYCLE
 * (checkout_initiated → ... → completed). Skips payment_verification
 * (transient) and refused when orders reference it (payment not verified,
 * terminal states, etc.).
 */

import { fail, ok, readJson } from "@/lib/route";
import { requireStoreAdmin } from "@/lib/store/auth";
import { getOrder } from "@/lib/store/checkout";
import { getStoreDb } from "@/lib/store-db";
import { notifyCustomer, type OrderEvent } from "@/lib/store/notifications";
import { z } from "zod";

/** Same linear order as the frontend ORDER_LIFECYCLE, minus transient payment_verification. */
const LIFECYCLE: OrderState[] = [
  "checkout_initiated",
  "awaiting_payment",
  "payment_confirmed",
  "processing",
  "delivery_scheduled",
  "awaiting_delivery",
  "delivery_in_progress",
  "delivery_verified",
  "completed",
];

type OrderState =
  | "checkout_initiated"
  | "awaiting_payment"
  | "payment_verification"
  | "payment_confirmed"
  | "processing"
  | "delivery_scheduled"
  | "awaiting_delivery"
  | "delivery_in_progress"
  | "delivery_verified"
  | "completed"
  | "cancelled"
  | "refund_pending"
  | "refunded"
  | "disputed";

const stateLabels: Record<OrderState, string> = {
  checkout_initiated: "Order placed",
  awaiting_payment: "Payment pending",
  payment_verification: "Verifying payment",
  payment_confirmed: "Payment confirmed",
  processing: "Preparing",
  delivery_scheduled: "Delivery scheduled",
  awaiting_delivery: "Ready for delivery",
  delivery_in_progress: "Delivering",
  delivery_verified: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
  refund_pending: "Refund pending",
  refunded: "Refunded",
  disputed: "Disputed",
};

const advanceSchema = z.object({
  orderId: z.string().min(1),
  orderState: z.enum([
    "checkout_initiated",
    "awaiting_payment",
    "payment_confirmed",
    "processing",
    "delivery_scheduled",
    "awaiting_delivery",
    "delivery_in_progress",
    "delivery_verified",
    "completed",
  ]),
});

export const dynamic = "force-dynamic";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireStoreAdmin(request);
    const { id } = await params;
    const body = advanceSchema.parse(await readJson(request));

    if (body.orderId !== id) {
      return fail({
        status: 400,
        body: { error: { code: "id_mismatch", message: "Order ID mismatch." } },
      });
    }

    const order = await getOrder(id);
    if (!order) {
      return fail({
        status: 404,
        body: { error: { code: "order_not_found", message: "Order not found." } },
      });
    }

    const current = String(order.orderState);
    const target = body.orderState;

    // Terminal states cannot be advanced.
    const terminal = ["completed", "cancelled", "refunded", "disputed"];
    if (terminal.includes(current)) {
      return fail({
        status: 409,
        body: {
          error: {
            code: "terminal_state",
            message: `Order is already ${stateLabels[current as OrderState] ?? current}.`,
          },
        },
      });
    }

    // Cannot go backward.
    const curIdx = LIFECYCLE.indexOf(current as OrderState);
    const tgtIdx = LIFECYCLE.indexOf(target);
    if (curIdx < 0 || tgtIdx < 0 || tgtIdx <= curIdx) {
      return fail({
        status: 400,
        body: {
          error: {
            code: "invalid_transition",
            message: `Cannot advance from ${current} to ${target}.`,
          },
        },
      });
    }

    // Only allow one step at a time.
    if (tgtIdx !== curIdx + 1) {
      const nextState = LIFECYCLE[curIdx + 1];
      return fail({
        status: 400,
        body: {
          error: {
            code: "must_advance_one_step",
            message: `Advance one step at a time — next state is ${stateLabels[nextState as OrderState] ?? nextState}.`,
          },
        },
      });
    }

    // Guard: delivery_scheduled and beyond require payment verified.
    if (
      target !== "payment_confirmed" &&
      target !== "processing" &&
      String(order.paymentState) !== "verified"
    ) {
      return fail({
        status: 409,
        body: {
          error: {
            code: "payment_not_verified",
            message: "Payment must be verified before advancing past payment confirmed.",
          },
        },
      });
    }

    const db = await getStoreDb();
    const now = new Date().toISOString();
    await db.execute({
      sql: `UPDATE vanta_orders SET order_state = ?, updated_at = ? WHERE id = ?`,
      args: [target, now, id],
    });

    const updated = await getOrder(id);

    // Notify the customer at the milestones that have a message template
    // (the typed Order is camelCase — the snake_case fields this was
    // written against are the raw row's, and never existed here).
    // Intermediate steps stay visible on the customer's tracking page.
    const milestoneEvent: Partial<Record<OrderState, OrderEvent>> = {
      delivery_scheduled: "delivery_scheduled",
      delivery_verified: "delivery_verified",
    };
    const event = milestoneEvent[target];
    if (event) {
      notifyCustomer(order.customerId, event, {
        id: order.id,
        productId: order.productId,
        amountCents: order.amountCents,
        currency: order.currency,
        inGameName: order.inGameName,
        playerId: order.playerId,
      }).catch((err) => console.error("Notification failed:", err));
    }

    return ok({
      orderId: id,
      orderState: updated?.orderState ?? target,
      previousState: current,
    });
  } catch (err) {
    return fail(err);
  }
}
