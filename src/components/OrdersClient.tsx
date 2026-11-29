"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { vantaApi, formatPrice, type VantaOrder, type VantaProduct } from "@/lib/store/client";
import { StoreShell } from "@/components/StoreShell";
import { OrdersSkeleton } from "@/components/skeleton";
import { Box } from "lucide-react";

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function paymentLabel(method: string): string {
  switch ((method || "").toLowerCase()) {
    case "stars":
      return "Stars";
    case "eft":
      return "EFT";
    case "payfast":
      return "PayFast";
    case "wallet":
      return "Wallet";
    default:
      return method ? method.replace(/_/g, " ") : "Payment";
  }
}

function statusLabel(order: VantaOrder): string {
  if (!order.orderState) return "Processing";
  return order.orderState
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Status pill — one glance at where the order stands in the real lifecycle. */
function StatusBadge({ order }: { order: VantaOrder }) {
  if (order.orderState === "completed") {
    return (
      <span className="rounded-full border border-ok/40 bg-ok/10 px-2.5 py-1 text-[11px] font-bold text-ok">
        Completed
      </span>
    );
  }
  if (order.orderState === "cancelled") {
    return (
      <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-[11px] font-bold text-destructive">
        Cancelled
      </span>
    );
  }
  return (
    <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-bold text-primary">
      {statusLabel(order)}
    </span>
  );
}

/** Orders — a summary panel over one grouped purchase-history card.
 *  Rows carry name and quantity, date / order number / payment method,
 *  the live status and the amount; the detail page keeps the rest. */
export function OrdersClient() {
  const [orders, setOrders] = useState<VantaOrder[]>([]);
  const [products, setProducts] = useState<VantaProduct[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const [{ orders: os }, prods] = await Promise.all([
          vantaApi.orders(),
          vantaApi.products({}),
        ]);
        setOrders(os.slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
        setProducts(prods.products ?? []);
      } catch {
        setOrders([]);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading)
    return (
      <StoreShell>
        <OrdersSkeleton />
      </StoreShell>
    );

  // The snapshot wins: an order outlives its product, so history reads from
  // what was bought. Live lookup is only a fallback for pre-snapshot rows.
  const nameOf = (order: { productId: number; productName?: string | null }) =>
    (order.productName ?? products.find((p) => p.id === order.productId)?.name ?? "Item");

  const displayName = (order: VantaOrder) => {
    const name = nameOf(order);
    const game = products.find((p) => p.id === order.productId)?.game;
    if (!game || /cpm\s*[12]/i.test(name)) return name;
    return `${game === "cpm1" ? "CPM 1" : "CPM 2"} — ${name}`;
  };

  return (
    <StoreShell>
      <section className="mx-auto w-full max-w-3xl">
        {/* Summary panel — what this page is and what lands here */}
        <div
          className="rounded-[24px] border border-border p-5 shadow-sm sm:p-6"
          style={{
            backgroundColor: "var(--card)",
            backgroundImage:
              "linear-gradient(135deg, color-mix(in srgb, var(--primary) 16%, var(--card)) 0%, var(--card) 56%, color-mix(in srgb, var(--primary) 7%, var(--card)) 100%)",
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
                Your purchases.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-ink-soft">
                Follow each order from payment to delivery, and open one to see its full
                details.
              </p>
            </div>
            <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-primary/30 bg-secondary text-primary">
              <Box className="h-7 w-7" aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Purchase history */}
        <div className="mb-3 mt-8 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <Box className="h-5 w-5 text-primary" aria-hidden="true" />
            Purchase history
          </h2>
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-ink-soft">
            {orders.length} shown
          </span>
        </div>

        {orders.length === 0 ? (
          <div className="rounded-[24px] border border-border bg-secondary p-8 text-center sm:p-10">
            <p className="font-semibold text-foreground">No purchases yet.</p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-ink-soft">
              Browse the catalogue and place your first order — the confirmation lands here.
            </p>
            <Link
              href="/store"
              className="mt-5 inline-block rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
            >
              Back to the garage
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-border overflow-hidden rounded-[24px] border border-border bg-secondary shadow-sm">
            {orders.map((order) => (
              <li key={order.id}>
                <Link
                  href={`/store/orders/${order.id}`}
                  className="flex items-start gap-3 px-4 py-4 transition-colors sm:px-5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[15px] font-semibold leading-snug text-foreground">
                      {displayName(order)}
                      <span className="ml-1 font-normal text-ink-soft">
                        × {order.quantity ?? 1}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-ink-faint">
                      {fmtDate(order.createdAt)} · #{order.id.slice(-6)} ·{" "}
                      {paymentLabel(order.paymentMethod)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <StatusBadge order={order} />
                    <span className="num text-xs font-bold text-foreground">
                      {formatPrice(order.amountCents, order.currency)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {/* Quiet footer links — policies and help, one tap away */}
        <nav
          aria-label="Orders page links"
          className="mt-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 border-t border-border pt-5 text-xs font-semibold text-ink-soft"
        >
          <Link href="/store/profile/legal/terms" className="transition-colors hover:text-foreground">
            Terms of Use
          </Link>
          <span aria-hidden="true" className="text-ink-faint">·</span>
          <Link href="/store/profile/legal/privacy" className="transition-colors hover:text-foreground">
            Privacy Policy
          </Link>
          <span aria-hidden="true" className="text-ink-faint">·</span>
          <Link href="/store/support" className="transition-colors hover:text-foreground">
            Support
          </Link>
        </nav>
      </section>
    </StoreShell>
  );
}
