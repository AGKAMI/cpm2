/*
 * From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/orange-newt-23
 * MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
 */

"use client";

/**
 * VANTA GARAGE — order progress tracking.
 *
 * Vertical stepper adapted from the Uiverse card credited above (circles
 * joined by a line, title + status pill + time per step), restyled on the
 * app's theme tokens so it follows the active palette instead of the
 * source's fixed white/slate. It maps the REAL order lifecycle
 * (vanta_orders.order_state) to steps; the parent polls, so the stepper
 * advances live when the state changes.
 *
 * Two deliberate departures from the source card:
 *  - No Previous/Next buttons. Those are wizard controls; order progress
 *    is driven by the real order state, and a button that appears to move
 *    an order forward would be lying to the customer.
 *  - No "Estimated:" dates on pending steps — we don't know them. Pending
 *    steps show their plain-English hint instead. Times appear only where
 *    the order record actually knows them (placed = createdAt, the
 *    current step = updatedAt).
 */

export const ORDER_LIFECYCLE = [
  { key: "checkout_initiated", label: "Order placed", hint: "We have your order" },
  { key: "awaiting_payment", label: "Payment pending", hint: "EFT proof or card confirmation" },
  { key: "payment_verification", label: "Verifying payment", hint: "Confirming your payment" },
  { key: "payment_confirmed", label: "Payment confirmed", hint: "Payment received" },
  { key: "processing", label: "Preparing", hint: "Build in the garage" },
  { key: "delivery_scheduled", label: "Delivery scheduled", hint: "Appointment set" },
  { key: "awaiting_delivery", label: "Awaiting delivery", hint: "Ready for you" },
  { key: "delivery_in_progress", label: "Delivering", hint: "On the way to your garage" },
  { key: "delivery_verified", label: "Delivered", hint: "Vehicle in your garage" },
  { key: "completed", label: "Completed", hint: "Order fulfilled" },
] as const;

const TERMINAL: Record<string, { label: string; tone: "red" | "amber" }> = {
  cancelled: { label: "Cancelled", tone: "red" },
  refund_pending: { label: "Refund pending", tone: "amber" },
  refunded: { label: "Refunded", tone: "amber" },
  disputed: { label: "Disputed", tone: "red" },
};

/** Step index for an order — falls back to the payment state when the
 *  order state is not on the happy path (pending → awaiting payment). */
export function orderStepIndex(orderState: string, paymentState: string): number {
  const terminal = TERMINAL[orderState];
  if (terminal) return -1;
  const direct = ORDER_LIFECYCLE.findIndex((s) => s.key === orderState);
  if (direct >= 0) return direct;
  if (paymentState === "verified") return ORDER_LIFECYCLE.findIndex((s) => s.key === "payment_confirmed");
  if (paymentState === "pending") return ORDER_LIFECYCLE.findIndex((s) => s.key === "awaiting_payment");
  return 0;
}

export function orderTerminal(orderState: string) {
  return TERMINAL[orderState] ?? null;
}

/** "May 28, 10:24 AM" — the source card's time format. Null when the
 *  timestamp is missing or unparseable, so callers can fall back to the
 *  step hint rather than inventing a time. */
function formatStepTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${date}, ${time}`;
}

const CHECK_PATH =
  "M12.736 3.97a.733.733 0 0 1 1.047 0c.286.289.29.756.01 1.05L7.88 12.01a.733.733 0 0 1-1.065.02L3.217 8.384a.757.757 0 0 1 0-1.06.733.733 0 0 1 1.047 0l3.052 3.093 5.4-6.425z";

/** Vertical stepper for the order detail page. */
export function OrderProgress({
  orderState,
  paymentState,
  createdAt,
  updatedAt,
}: {
  orderState: string;
  paymentState: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}) {
  const terminal = orderTerminal(orderState);

  if (terminal) {
    const red = terminal.tone === "red";
    return (
      <div className="mb-6 flex gap-4">
        <span
          aria-hidden="true"
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-bold ${
            red ? "bg-destructive text-white" : "bg-warn text-white"
          }`}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            <path d="M7.002 11a1 1 0 1 1 2 0 1 1 0 0 1-2 0ZM7.1 4.995a.905.905 0 1 1 1.8 0l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 4.995Z" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">{terminal.label}</p>
          <span
            className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              red ? "bg-destructive/15 text-destructive" : "bg-warn/15 text-warn"
            }`}
          >
            {terminal.label}
          </span>
          <p className="mt-1 text-xs text-muted-foreground">
            This order is no longer moving through the steps below.
          </p>
        </div>
      </div>
    );
  }

  const index = orderStepIndex(orderState, paymentState);
  const allDone = orderState === "completed";
  const placedTime = formatStepTime(createdAt);
  const currentTime = formatStepTime(updatedAt) ?? placedTime;

  return (
    <ol aria-label="Order progress" className="mb-6">
      {ORDER_LIFECYCLE.map((step, i) => {
        const done = allDone || i < index;
        const active = !allDone && i === index;
        const isLast = i === ORDER_LIFECYCLE.length - 1;
        // Only honest times: placement is createdAt, the step we're on
        // began at updatedAt. Completed middle steps have no recorded
        // timestamp, and pending steps show their hint — never a guess.
        const time = done
          ? i === 0
            ? placedTime
            : null
          : active
            ? i === 0
              ? placedTime
              : currentTime
            : null;

        return (
          <li
            key={step.key}
            aria-current={active ? "step" : undefined}
            className="relative flex gap-4 pb-8 last:pb-0"
          >
            {!isLast && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-[19px] top-10 w-[2px] bg-border"
              />
            )}
            <span
              aria-hidden="true"
              className={`z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors duration-500 ${
                done
                  ? "bg-foreground text-background"
                  : active
                    ? "border-2 border-foreground text-foreground"
                    : "border-2 border-border text-muted-foreground"
              }`}
            >
              {done ? (
                <svg
                  viewBox="0 0 16 16"
                  className="h-4 w-4"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d={CHECK_PATH} />
                </svg>
              ) : (
                i + 1
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p
                className={`text-sm font-semibold ${
                  done || active ? "text-foreground" : "text-muted-foreground"
                }`}
              >
                {step.label}
              </p>
              <span
                className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  done
                    ? "bg-ok/15 text-ok"
                    : active
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {done ? "Completed" : active ? "In Progress" : "Pending"}
              </span>
              <p className="mt-1 text-xs text-muted-foreground">
                {time ?? step.hint}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Slim variant for the orders list rows. */
export function OrderProgressSlim({
  orderState,
  paymentState,
}: {
  orderState: string;
  paymentState: string;
}) {
  const terminal = orderTerminal(orderState);
  const index = orderStepIndex(orderState, paymentState);
  const total = ORDER_LIFECYCLE.length;
  const pct = terminal ? 100 : (index / (total - 1)) * 100;

  return (
    <div className="w-full">
      <div className="relative h-1.5 rounded-full bg-secondary overflow-hidden">
        <div
          className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ease-out ${
            terminal ? (terminal.tone === "red" ? "bg-destructive" : "bg-warn") : "bg-primary"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[9px] text-muted-foreground">
        <span>{terminal ? terminal.label : ORDER_LIFECYCLE[Math.max(index, 0)].label}</span>
        <span className="num">{terminal ? "" : `${index + 1}/${total}`}</span>
      </div>
    </div>
  );
}
