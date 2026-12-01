"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { vantaApi, formatPrice, type VantaOrder } from "@/lib/store/client";
import { StoreShell } from "@/components/StoreShell";
import { PageHeading } from "@/components/PageHeading";
import { AdminEftSkeleton } from "@/components/skeleton";
import { Button } from "@/components/ui/Button";
import { ImageLightbox } from "@/components/ImageLightbox";
import { Modal } from "@/components/ui/Modal";
import { Field, TextInput } from "@/components/ui/Field";

type OrderWithProduct = VantaOrder & { productName?: string; productPrice?: number };

export function EftReviewClient() {
  const [orders, setOrders] = useState<OrderWithProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"pending" | "verified" | "all">("pending");
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [advanceBusyIds, setAdvanceBusyIds] = useState<Set<string>>(new Set());

  // Rejection modal state
  const [rejectModal, setRejectModal] = useState(false);
  const [rejectOrderId, setRejectOrderId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  // Proof-of-payment preview (in-app lightbox — never a new tab)
  const [proofSrc, setProofSrc] = useState<string | null>(null);

  // Evidence modal state
  const [evidenceModal, setEvidenceModal] = useState(false);
  const [evidenceOrderId, setEvidenceOrderId] = useState<string | null>(null);
  const [evidenceUrl, setEvidenceUrl] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const { orders: os } = await vantaApi.adminOrders();
        const enriched = os.map((o) => ({
          ...o,
          productName: o.inGameName ? `Vehicle #${o.productId}` : `Vehicle #${o.productId}`,
          productPrice: o.amountCents,
        }));
        setOrders(enriched);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load orders.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const filtered = orders.filter((o) => {
    if (tab === "pending") return o.paymentState === "pending";
    if (tab === "verified") return o.paymentState === "verified";
    return true;
  });

  const isBusy = (id: string) => busyIds.has(id);

  const handleVerify = async (order: VantaOrder) => {
    setBusyIds((prev) => new Set([...prev, order.id]));
    try {
      await vantaApi.verifyPayment(order.id);
      setOrders((curr) =>
        curr.map((o) =>
          o.id === order.id
            ? { ...o, paymentState: "verified", orderState: "payment_confirmed" }
            : o,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(order.id);
        return next;
      });
    }
  };

  const openReject = (orderId: string) => {
    setRejectOrderId(orderId);
    setRejectReason("");
    setRejectModal(true);
  };

  const closeReject = () => {
    setRejectModal(false);
    setRejectOrderId(null);
    setRejectReason("");
  };

  const handleRejectSubmit = async () => {
    if (!rejectOrderId) return;
    setBusyIds((prev) => new Set([...prev, rejectOrderId]));
    try {
      await vantaApi.rejectPayment(rejectOrderId, rejectReason || undefined);
      setOrders((curr) =>
        curr.map((o) =>
          o.id === rejectOrderId
            ? { ...o, paymentState: "rejected", orderState: "cancelled" }
            : o,
        ),
      );
      closeReject();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Rejection failed.");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(rejectOrderId ?? "");
        return next;
      });
    }
  };

  const openEvidence = (orderId: string) => {
    setEvidenceOrderId(orderId);
    setEvidenceUrl("");
    setEvidenceModal(true);
  };

  const closeEvidence = () => {
    setEvidenceModal(false);
    setEvidenceOrderId(null);
    setEvidenceUrl("");
  };

  const handleEvidenceSubmit = async () => {
    if (!evidenceOrderId) return;
    if (!evidenceUrl.trim()) return;
    setBusyIds((prev) => new Set([...prev, evidenceOrderId]));
    try {
      await vantaApi.setDeliveryEvidence(evidenceOrderId, evidenceUrl.trim());
      setOrders((curr) =>
        curr.map((o) =>
          o.id === evidenceOrderId
            ? { ...o, orderState: "delivery_scheduled", appointmentId: "set" }
            : o,
        ),
      );
      closeEvidence();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evidence upload failed.");
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(evidenceOrderId ?? "");
        return next;
      });
    }
  };

  /** Advance an order one step forward through the order lifecycle. */
  const NEXT_STATE: Record<string, { target: string; label: string }> = {
    payment_confirmed: { target: "processing", label: "Mark as Preparing" },
    processing: { target: "delivery_scheduled", label: "Schedule Delivery" },
    delivery_scheduled: { target: "awaiting_delivery", label: "Mark as Ready for Delivery" },
    awaiting_delivery: { target: "delivery_in_progress", label: "Mark as Delivering" },
    delivery_in_progress: { target: "delivery_verified", label: "Mark as Delivered" },
    delivery_verified: { target: "completed", label: "Mark as Completed" },
  };

  const handleAdvance = async (order: VantaOrder) => {
    const next = NEXT_STATE[order.orderState];
    if (!next) return;
    setAdvanceBusyIds((prev) => new Set([...prev, order.id]));
    try {
      await vantaApi.advanceOrderState(order.id, next.target);
      setOrders((curr) =>
        curr.map((o) =>
          o.id === order.id ? { ...o, orderState: next.target } : o,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Advance failed.");
    } finally {
      setAdvanceBusyIds((prev) => {
        const nextSet = new Set(prev);
        nextSet.delete(order.id);
        return nextSet;
      });
    }
  };

  if (loading)
    return (
      <StoreShell>
        <PageHeading folio="05" title="EFT Review" backHref="/store/admin" />
        <AdminEftSkeleton />
      </StoreShell>
    );

  const pendingCount = orders.filter((o) => o.paymentState === "pending" && o.paymentMethod === "eft").length;

  return (
    <StoreShell>
      <PageHeading folio="05" title="EFT Review" meta={`${pendingCount} awaiting proof`} backHref="/store/admin" />

      {error && (
        <div className="p-4 rounded-md border border-destructive bg-destructive/10 text-xs text-destructive mb-4">
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 px-4 mb-4 border-b border-border">
        <button
          onClick={() => setTab("pending")}
          className={`px-4 py-2 text-xs font-bold rounded-md ${
            tab === "pending"
              ? "bg-primary text-primary-foreground"
              : "bg-background text-ink-soft hover:bg-surface-deep"
          }`}
        >
          Awaiting proof ({pendingCount})
        </button>
        <button
          onClick={() => setTab("verified")}
          className={`px-4 py-2 text-xs font-bold rounded-md ${
            tab === "verified"
              ? "bg-primary text-primary-foreground"
              : "bg-background text-ink-soft hover:bg-surface-deep"
          }`}
        >
          Verified
        </button>
        <button
          onClick={() => setTab("all")}
          className={`px-4 py-2 text-xs font-bold rounded-md ${
            tab === "all"
              ? "bg-primary text-primary-foreground"
              : "bg-background text-ink-soft hover:bg-surface-deep"
          }`}
        >
          All
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="px-4 py-8 text-center text-ink-soft">
          <p className="text-sm">No orders match this filter.</p>
          {tab === "pending" && (
            <p className="text-[10px] mt-1">All EFT payments are up to date.</p>
          )}
        </div>
      ) : (
        <div className="grid gap-3 px-4">
          {filtered.map((order) => (
            <EftOrderCard
              key={order.id}
              order={order}
              isBusy={isBusy(order.id)}
              onVerify={() => handleVerify(order)}
              onReject={() => openReject(order.id)}
              onEvidence={() => openEvidence(order.id)}
              onViewProof={() => order.eftProofUrl && setProofSrc(order.eftProofUrl)}
              advance={NEXT_STATE[order.orderState] ?? null}
              advanceBusy={advanceBusyIds.has(order.id)}
              onAdvance={() => handleAdvance(order)}
            />
          ))}
        </div>
      )}
      
      {/* Reject payment modal */}
      <Modal
        open={rejectModal}
        onClose={closeReject}
        title="Reject Payment"
        subtitle="Enter an optional reason for rejecting this EFT payment."
        width="max-w-md"
      >
        <Field label="Reason (optional)">
          <TextInput
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="e.g. Proof of payment not received"
            className="flex-1"
          />
        </Field>
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4 mt-2">
          <Button variant="outline" onClick={closeReject} size="sm">
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleRejectSubmit}
            disabled={busyIds.has(rejectOrderId ?? "")}
            size="sm"
          >
            Reject Payment
          </Button>
        </footer>
      </Modal>

      <ImageLightbox
        images={proofSrc ? [{ src: proofSrc, alt: "EFT proof of payment" }] : []}
        index={proofSrc ? 0 : null}
        onClose={() => setProofSrc(null)}
        onIndexChange={() => {}}
      />

      {/* Delivery evidence modal */}
      <Modal
        open={evidenceModal}
        onClose={closeEvidence}
        title="Add Delivery Evidence"
        subtitle="Paste a photo or screenshot link showing delivery was completed."
        width="max-w-md"
      >
        <Field label="Delivery evidence URL">
          <TextInput
            value={evidenceUrl}
            onChange={(e) => setEvidenceUrl(e.target.value)}
            placeholder="https://..."
            className="flex-1"
          />
        </Field>
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4 mt-2">
          <Button variant="outline" onClick={closeEvidence} size="sm">
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleEvidenceSubmit}
            disabled={busyIds.has(evidenceOrderId ?? "") || !evidenceUrl.trim()}
            size="sm"
          >
            Save Evidence
          </Button>
        </footer>
      </Modal>
    </StoreShell>
  );
}

function EftOrderCard({
  order,
  isBusy,
  onVerify,
  onReject,
  onEvidence,
  onViewProof,
  advance,
  advanceBusy,
  onAdvance,
}: {
  order: OrderWithProduct;
  isBusy: boolean;
  onVerify: () => void;
  onReject: () => void;
  onEvidence: () => void;
  onViewProof: () => void;
  /** Next lifecycle step for this order, when one exists. */
  advance: { label: string } | null;
  advanceBusy: boolean;
  onAdvance: () => void;
}) {
  const [proofImgFailed, setProofImgFailed] = useState(false);
  const isEft = order.paymentMethod === "eft";
  const awaiting = order.paymentState === "pending" && isEft;
  const verified = order.paymentState === "verified";
  const rejected = order.paymentState === "rejected";
  const hasEvidence = Boolean(order.appointmentId);

  const stateVariant =
    awaiting ? "border-primary text-primary" : rejected ? "border-destructive text-destructive" : "border-border text-muted-foreground";

  return (
    <article className="group relative rounded-xl border border-border p-4 hover:border-primary">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="num text-xs text-muted-foreground">#{order.id.slice(-8)}</span>
        <span
          className={`text-[10px] uppercase tracking-[0.15em] px-2 py-0.5 rounded border ${stateVariant}`}
        >
          {order.paymentMethod.toUpperCase()} · {order.paymentState.replace(/_/g, " ")}
        </span>
      </div>

      <div className="flex items-baseline gap-2 mb-2">
        <span className="num text-sm font-medium text-foreground">{formatPrice(order.amountCents, order.currency)}</span>
        <span className="num text-xs text-muted-foreground">#{order.productId}</span>
      </div>

      <div className="mt-2 flex items-center gap-2 text-[11px] mb-3">
        <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">Player</span>
        <span className="num text-foreground">{order.playerId}</span>
        <span className="text-muted-foreground" aria-hidden="true">/</span>
        <span className="text-foreground">{order.inGameName}</span>
      </div>

      {/* The customer's EFT proof of payment. Admins used to verify bank
          transfers with no evidence because nothing ever displayed it. */}
      {isEft && order.eftProofUrl ? (
        <div className="mb-3 overflow-hidden rounded-lg border border-border">
          {!proofImgFailed && (
            <button
              type="button"
              onClick={onViewProof}
              className="block w-full cursor-pointer"
              aria-label={`View proof of payment for order #${order.id.slice(-8)}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={order.eftProofUrl}
                alt={`EFT proof for order #${order.id.slice(-8)}`}
                className="h-32 w-full object-cover"
                loading="lazy"
                onError={() => setProofImgFailed(true)}
              />
            </button>
          )}
          <div className="flex items-center justify-between gap-2 border-t border-border px-3 py-2">
            <span className="text-[11px] text-muted-foreground">Proof of payment</span>
            <Button variant="outline" size="sm" onClick={onViewProof}>
              View proof
            </Button>
          </div>
        </div>
      ) : isEft ? (
        <p className="mb-3 rounded-lg border border-dashed border-border px-3 py-2 text-[11px] text-muted-foreground">
          No proof of payment uploaded yet — the customer can attach one from their order page.
        </p>
      ) : null}

      {/* Action buttons */}
      <div className="grid grid-cols-2 gap-2 mb-3">
        {awaiting && (
          <>
            <Button
              variant="primary"
              size="sm"
              onClick={onVerify}
              disabled={isBusy}
              className="w-full"
            >
              {isBusy ? "Verifying…" : "Verify payment"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={onReject}
              disabled={isBusy}
              className="w-full"
            >
              {isBusy ? "…" : "Reject"}
            </Button>
          </>
        )}
        {verified && !hasEvidence && (
          <Button
            variant="outline"
            size="sm"
            onClick={onEvidence}
            disabled={isBusy}
            className="w-full col-span-2"
          >
            {isBusy ? "Uploading…" : "Add delivery evidence"}
          </Button>
        )}
        {verified && hasEvidence && (
          <span className="col-span-2 flex items-center justify-center gap-1 text-[10px] text-primary">
            <span className="w-1.5 h-1.5 rounded-full bg-primary"></span>
            Delivery evidence uploaded
          </span>
        )}
        {rejected && (
          <span className="col-span-2 flex items-center justify-center gap-1 text-[10px] text-destructive">
            Payment rejected — stock released
          </span>
        )}
        {/* State advancement — one step forward through the order lifecycle */}
        {advance && (
          <Button
            variant="outline"
            size="sm"
            onClick={onAdvance}
            disabled={isBusy || advanceBusy}
            className="w-full col-span-2"
          >
            {advanceBusy ? "Advancing…" : advance.label}
          </Button>
        )}
      </div>

      <div className="mt-3 pt-3 border-t border-border flex items-center justify-between">
        <Link
          href={`/store/orders/${order.id}`}
          className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground hover:text-primary hover:underline underline-link cursor-pointer"
        >
          View order
        </Link>
        <span aria-hidden="true" className="num text-[11px] text-muted-foreground">
          &rarr;
        </span>
      </div>
    </article>
  );
}
