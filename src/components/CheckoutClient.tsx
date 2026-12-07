"use client";

import { clampQuantity, maxQuantity } from "@/lib/store/quantity";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { vantaApi, formatPrice, getOrderAccessToken, rememberOrderAccess, type VantaProduct } from "@/lib/store/client";
import { effectiveUnitPriceCents, approxStarsForCents } from "@/lib/store/pricing";
import { StoreShell } from "@/components/StoreShell";
import { Button } from "@/components/ui/Button";
import { CheckoutSkeleton } from "@/components/skeleton";
import { Field, TextInput } from "@/components/ui/Field";
import { Uploader } from "@/components/ui/Uploader";
import { StagedProgress } from "@/components/ui/StagedProgress";
import { isTelegramPlatform } from "@/lib/client-initdata";
import { SignInGate, useStoreAuth } from "@/components/StoreAuthGate";
import { StarIcon } from "@/components/StarIcon";

export function CheckoutClient({ productId }: { productId: number }) {
  // Checkout is members-only (user request): guests browse, accounts buy.
  const authed = useStoreAuth();
  const [product, setProduct] = useState<VantaProduct | null>(null);
  const [media, setMedia] = useState<{ publicUrl: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [playerId, setPlayerId] = useState("");
  const [inGameName, setInGameName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"eft" | "payfast" | "stars" | "wallet">("eft");
  // Store credit — shown as a payment option only when the balance covers the
  // order total (null = unknown or signed out).
  const [walletCents, setWalletCents] = useState<number | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofFileName, setProofFileName] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  // Units to buy. Starts from ?qty= (the Telegram bot's product card sets it).
  const [quantity, setQuantity] = useState(1);
  // Telegram Stars is only spendable inside Telegram — the option is
  // hidden entirely elsewhere (platform detected after mount so SSR
  // never guesses).
  const [onTelegram, setOnTelegram] = useState(false);
  useEffect(() => {
    setOnTelegram(isTelegramPlatform());
  }, []);
  // PayFast only settles in ZAR, so it is offered for ZAR products only.
  const payfastAvailable = (product?.currency || "ZAR").toUpperCase() === "ZAR";
  // Which checkout phase is running (place order -> upload proof ->
  // confirm), narrated above the confirm button while busy.
  const [checkoutStage, setCheckoutStage] = useState(0);
  const checkoutSteps =
    paymentMethod === "eft" && proofFile
      ? [
          { label: "Placing your order" },
          { label: "Uploading proof of payment" },
          { label: "Confirming your order" },
        ]
      : [{ label: "Placing your order" }, { label: "Confirming your order" }];
  useEffect(() => {
    let live = true;
    vantaApi
      .wallet()
      .then((data) => {
        if (live) setWalletCents(data.wallet.balanceCents);
      })
      .catch(() => {
        if (live) setWalletCents(null);
      });
    return () => {
      live = false;
    };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [eftDetailsOpen, setEftDetailsOpen] = useState(false);

  // Per-field validation state
  const [playerIdError, setPlayerIdError] = useState<string | null>(null);
  const [inGameNameError, setInGameNameError] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);
  // Red field styling only after a failed confirm attempt — while typing,
  // incomplete fields stay neutral and complete ones turn green.
  const [attempted, setAttempted] = useState(false);

  // Load product data on mount.
  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        const [pRes, mRes] = await Promise.all([
          vantaApi.products({}),
          vantaApi.media(productId),
        ]);
        const p = pRes.products.find((x) => x.id === productId);
        if (!p) {
          setLoading(false);
          return;
        }
        setProduct(p);
        setMedia(mRes.media.map((m) => ({ publicUrl: m.publicUrl })));
      } catch {
        setLoading(false);
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [productId]);

  // ?qty= from a link (the Telegram product card). Clamped to what is in stock.
  const qtyFromUrlApplied = useRef(false);
  useEffect(() => {
    if (!product || qtyFromUrlApplied.current || typeof window === "undefined") return;
    qtyFromUrlApplied.current = true;
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("qty");
    setQuantity(clampQuantity(raw ?? 1, product.stockQuantity));
    // ?pay=eft or ?pay=payfast from the Telegram product card: open on that method.
    const pay = params.get("pay");
    if (pay === "eft" || pay === "payfast") setPaymentMethod(pay);
  }, [product]);

  // Prefill the buyer's CPM2 ID / in-game name from their profile so they
  // never have to retype it on every checkout (Telegram buyers especially).
  useEffect(() => {
  let alive = true;
  (async () => {
    if (playerId.trim() && inGameName.trim()) return; // already set
    try {
      const { customer } = await vantaApi.profile();
      if (alive && customer) {
        if (!playerId.trim() && customer.playerId) setPlayerId(customer.playerId);
        if (!inGameName.trim() && customer.inGameName) setInGameName(customer.inGameName);
      }
    } catch {
      // profile unavailable — buyer types it manually
    }
  })();
  return () => {
    alive = false;
  };
  }, []);

  // Stash the player ID as a convenience for later checkout forms. It is NOT
  // used as identity/authorisation anywhere on the server.
  useEffect(() => {
    if (playerId.trim() && typeof window !== "undefined") {
      window.localStorage.setItem("vanta_player_id", playerId.trim());
    }
  }, [playerId]);

  // Per-unit prices times the chosen quantity (the server prices the order the same way).
  const subtotal = (product?.basePriceCents ?? 0) * quantity;
  // Same price math the checkout APIs use: product discount + live promotion.
  const sellingCents = product ? effectiveUnitPriceCents(product, product.promo) * quantity : 0;
  const discountCents = Math.max(0, subtotal - sellingCents);
  const deliveryFeeCents = 0;
  const totalCents = sellingCents + deliveryFeeCents;
  const onSale = discountCents > 0;
  const discountLabel = product?.promo?.discountPercent
    ? `Sale + promotion (${product.discountPercent}% + ${product.promo.discountPercent}%)`
    : `Discount (${product?.discountPercent ?? 0}%)`;

  // Validation helpers
  const validatePlayerId = (pid: string): string | null => {
    const trimmed = pid.trim().toUpperCase();
    if (!trimmed) return "Player ID is required";
    if (!/^[A-Z]{2}\d{6}$/.test(trimmed)) return "Must be 2 letters + 6 digits (e.g. AB123456)";
    return null;
  };

  const validateInGameName = (name: string): string | null => {
    const trimmed = name.trim();
    if (!trimmed) return "CPM 2 username is required";
    if (trimmed.length < 2) return "CPM 2 username is too short";
    return null;
  };

  const validateProof = (method: string, file: File | null): string | null => {
    if (method === "eft" && !file) return "Please upload EFT proof of payment";
    return null;
  };

  const validateAll = (): boolean => {
    const pIdErr = validatePlayerId(playerId);
    const nameErr = validateInGameName(inGameName);
    const proofErr = validateProof(paymentMethod, proofFile);

    setPlayerIdError(pIdErr);
    setInGameNameError(nameErr);
    setProofError(proofErr);
    setAttempted(true);

    return !pIdErr && !nameErr && !proofErr;
  };

  /** Scroll to the first missing field (id-based, no DOM class guessing). */
  const scrollToFirstInvalid = () => {
    const firstInvalidId = validatePlayerId(playerId)
      ? "checkout-player-id"
      : validateInGameName(inGameName)
        ? "checkout-ingame-name"
        : validateProof(paymentMethod, proofFile)
          ? "checkout-proof-upload"
          : null;
    if (firstInvalidId) {
      document.getElementById(firstInvalidId)?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product) return;

    if (!validateAll()) {
      setError("Please complete the highlighted fields.");
      scrollToFirstInvalid();
      return;
    }

    setCheckoutBusy(true);
    setCheckoutStage(0);
    try {
      const idempotencyKey = `checkout_${product.id}_${Date.now()}`;
      const { order, payfastUrl, starsInvoiceUrl, walletPaid, canUploadProof, orderAccessToken } = await vantaApi.checkout({
        productId: product.id,
        quantity,
        paymentMethod,
        playerId: playerId.trim(),
        inGameName: inGameName.trim(),
        idempotencyKey,
      });

      // Keep the order-scoped capability before any redirect (PayFast/Stars
      // return to the order page in this same browser).
      rememberOrderAccess(order.id, orderAccessToken);

      // Wallet — the server debited and confirmed the order in-request, so
      // there is no redirect: land straight on the paid order.
      if (walletPaid) {
        if (typeof window !== "undefined") {
          window.location.href = `/store/orders/${order.id}?paid=wallet`;
        }
        return;
      }

      if (payfastUrl) {
        if (typeof window !== "undefined") {
          window.location.href = payfastUrl;
        }
        return;
      }
      // Never fall through to the order page for a PayFast order with no URL:
      // it would look placed and paid when nothing was charged.
      if (paymentMethod === "payfast") {
        throw new Error("Card payments are not available right now. Please choose another method.");
      }

      // Telegram Stars — open the invoice natively inside the mini app.
      // "paid" is reported by Telegram itself; only then is the order page
      // safe to show (the webhook settles the order independently).
      if (starsInvoiceUrl) {
        const webApp = typeof window !== "undefined" ? window.Telegram?.WebApp : undefined;
        if (webApp?.openInvoice) {
          const status = await webApp.openInvoice(starsInvoiceUrl);
          if (status === "paid" && typeof window !== "undefined") {
            window.location.href = `/store/orders/${order.id}`;
          } else if (status === "failed") {
            setError("The Stars payment failed. Please try again.");
          }
          return;
        }
        // Outside Telegram, the invoice link opens the bot chat.
        if (typeof window !== "undefined") {
          window.open(starsInvoiceUrl, "_blank");
        }
        return;
      }

      // EFT: send the file the form collected. Without this the proof stayed
      // in React state and admins approved bank transfers with no evidence.
      let proofStatus = "";
      if (paymentMethod === "eft" && proofFile) {
        setCheckoutStage(1);
        if (canUploadProof) {
          const form = new FormData();
          form.set("orderId", order.id);
          form.set("file", proofFile);
          // A web guest has no customer session. Send the signed capability
          // returned by checkout, exactly as the order page does — otherwise
          // canAccessOrder() refuses the very first proof upload with 403.
          const token = getOrderAccessToken(order.id);
          const res = await fetch(`/api/store/checkout/${product.id}/proof`, {
            method: "POST",
            body: form,
            credentials: "same-origin",
            headers: token ? { "x-order-access": token } : undefined,
          });
          proofStatus = res.ok ? "" : "&proof=failed";
        } else {
          proofStatus = "&proof=sign-in-required";
        }
      }

      setCheckoutStage(checkoutSteps.length - 1);
      if (typeof window !== "undefined") {
        window.location.href = `/store/orders/${order.id}${proofStatus}`;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
    } finally {
      setCheckoutBusy(false);
    }
  };

  const isFormValid =
    !validatePlayerId(playerId) &&
    !validateInGameName(inGameName) &&
    !validateProof(paymentMethod, proofFile);

  if (loading || authed === null)
    return (
      <StoreShell>
        <CheckoutSkeleton />
      </StoreShell>
    );
  if (authed === false)
    return (
      <StoreShell>
        <SignInGate what="check out" />
      </StoreShell>
    );
  if (!product) return <StoreShell><p className="text-muted-foreground">Vehicle not found.</p></StoreShell>;

  const cover = media[0]?.publicUrl;

  return (
    <StoreShell>
      {/* Header */}
      <div className="flex items-center justify-between px-4 sm:px-6 mb-6">
        <Link href="/store" className="flex items-center gap-2 text-primary hover:underline underline-link cursor-pointer">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
          Back
        </Link>
        <h1 className="text-xl font-medium text-foreground">Checkout</h1>
        <Button variant="ghost" size="icon" aria-label="More options">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
        </Button>
      </div>

      {/* Selected vehicle */}
      <section className="panel rounded-xl border border-border p-4 mb-6">
        <div className="relative aspect-[4/3] rounded-lg bg-background overflow-hidden mb-3">
          {cover ? (
            <Image src={cover} alt={product.name} className="h-full w-full object-cover" loading="eager" priority width={800} height={600} sizes="(max-width: 768px) 100vw, 600px" style={{ objectFit: "cover" }} />
          ) : (
            <span className="num text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
              No photo yet
            </span>
          )}
        </div>
        <h2 className="text-sm font-medium text-foreground mb-1">{product.name}</h2>
        
        <div className="flex items-baseline gap-2 flex-wrap">
          {onSale && (
            <span className="num text-sm text-muted-foreground line-through">{formatPrice(subtotal, product.currency)}</span>
          )}
          <span className="num text-xl font-semibold text-primary">{formatPrice(totalCents, product.currency)}</span>
          {onSale && (
            <span className="num text-[10px] font-bold uppercase tracking-[0.14em] text-ok">Save {formatPrice(discountCents, product.currency)}</span>
          )}
        </div>
      </section>

      <form onSubmit={handleConfirm} className="space-y-6">
        {/* Contact Details */}
        <section className="panel rounded-xl border border-border p-6">
          <h3 className="text-sm font-semibold text-foreground mb-4">
            Contact Details
          </h3>
          <Field label="Player ID" hint="2 letters + 6 digits (e.g. AB123456)" htmlFor="checkout-player-id">
            <TextInput
              id="checkout-player-id"
              value={playerId}
              onChange={(e) => {
                const raw = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
                const validated = raw.replace(/^([A-Z]{2})(\d{0,6}).*$/, "$1$2");
                setPlayerId(validated);
              }}
              placeholder="e.g. AB123456"
              maxLength={8}
              className={
                playerIdError
                  ? "border-destructive border-glow-red"
                  : !validatePlayerId(playerId)
                    ? "border-ok"
                    : attempted
                      ? "border-destructive border-glow-red"
                      : ""
              }
            />
            {playerIdError && (
              <p className="text-[10px] text-destructive mt-1">{playerIdError}</p>
            )}
          </Field>
          <Field label="CPM 2 USERNAMES" hint="Your username in Car Parking Multiplayer 2" htmlFor="checkout-ingame-name">
            <TextInput
              id="checkout-ingame-name"
              value={inGameName}
              onChange={(e) => setInGameName(e.target.value)}
              placeholder="e.g. Thino M"
              className={
                inGameNameError
                  ? "border-destructive border-glow-red"
                  : !validateInGameName(inGameName)
                    ? "border-ok"
                    : attempted
                      ? "border-destructive border-glow-red"
                      : ""
              }
            />
            {inGameNameError && (
              <p className="text-[10px] text-destructive mt-1">{inGameNameError}</p>
            )}
          </Field>
        </section>

        {/* Payment Method */}
        <section className="panel rounded-xl border border-border p-6">
          <h3 className="text-sm font-semibold text-foreground mb-4">
            Payment Method
          </h3>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-md border border-border hover:border-primary hover:text-primary-foreground hover:border-primary transition-colors">
              <input type="radio" name="paymentMethod" value="eft" checked={paymentMethod === "eft"} onChange={() => setPaymentMethod("eft")} className="accent-primary" />
              <div className="flex-1">
                <div className="text-xs font-medium text-foreground">EFT Bank Transfer</div>
                <div className="text-[10px] text-muted-foreground">Pay via bank transfer. Upload proof after payment.</div>
              </div>
            </label>
            {/* PayFast settles in ZAR only; the server rejects other currencies. */}
            {payfastAvailable && (
              <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-md border border-border hover:border-primary hover:text-primary-foreground hover:border-primary transition-colors">
                <input type="radio" name="paymentMethod" value="payfast" checked={paymentMethod === "payfast"} onChange={() => setPaymentMethod("payfast")} className="accent-primary" />
                <div className="flex-1">
                  <div className="text-xs font-medium text-foreground">Card or instant EFT (PayFast)</div>
                  <div className="text-[10px] text-muted-foreground">Pay securely on PayFast. Your order is confirmed automatically once payment clears.</div>
                </div>
              </label>
            )}
            {onTelegram && (
              <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-md border border-border hover:border-primary hover:text-primary-foreground hover:border-primary transition-colors">
                <input type="radio" name="paymentMethod" value="stars" checked={paymentMethod === "stars"} onChange={() => setPaymentMethod("stars")} className="accent-primary" />
                <div className="flex-1">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-foreground"><StarIcon className="w-3.5 h-3.5" />Telegram Stars</div>
                  <div className="text-[10px] text-muted-foreground">Pay in-app with your Stars balance, instantly and without a card.{product ? ` About ${(product.promoStarsPrice ?? product.starsPrice) ? (product.promoStarsPrice ?? product.starsPrice)! * quantity : approxStarsForCents(totalCents)} Stars.` : ""}</div>
                </div>
              </label>
            )}
            {walletCents !== null && walletCents >= totalCents && (
              <label className="flex items-center gap-3 cursor-pointer select-none p-3 rounded-md border border-border hover:border-primary hover:text-primary-foreground hover:border-primary transition-colors">
                <input type="radio" name="paymentMethod" value="wallet" checked={paymentMethod === "wallet"} onChange={() => setPaymentMethod("wallet")} className="accent-primary" />
                <div className="flex-1">
                  <div className="text-xs font-medium text-foreground">Wallet balance</div>
                  <div className="text-[10px] text-muted-foreground">
                    Pay instantly with your store credit — R {(walletCents / 100).toFixed(2)} available.
                  </div>
                </div>
              </label>
            )}
</div>
        </section>

        {/* EFT Proof Upload */}
        {paymentMethod === "eft" && (
          <>
            <section className="panel rounded-xl border border-border p-6">
              <h3 className="text-sm font-semibold text-foreground mb-4">
                EFT Proof Upload
              </h3>
              <div className="flex flex-col gap-3">
                <Uploader
                  id="checkout-proof-upload"
                  accept=".png,.jpg,.jpeg,.webp"
                  error={attempted && !proofFileName}
                  fileName={proofFileName || null}
                  label="Click to upload proof of payment"
                  onFiles={(files) => {
                    const file = files?.[0] ?? null;
                    setProofFile(file);
                    setProofFileName(file?.name ?? "");
                  }}
                />
                {proofFileName && (
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                    <span className="num">{proofFileName}</span>
                    <span>PNG, JPG or WEBP · Max 5MB</span>
                  </div>
                )}
                {!proofFileName && (
                  <p className="text-[10px] text-muted-foreground">PNG, JPG or WEBP · Max 5MB</p>
                )}
                {proofError && (
                  <p className="text-[10px] text-destructive mt-1">{proofError}</p>
                )}
              </div>
            </section>

            {/* EFT Bank Details */}
            <section className="panel rounded-xl border border-primary bg-primary/5 p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-primary">EFT Bank Details</h3>
                <Button variant="ghost" size="sm" onClick={(e) => {
                  e.preventDefault();
                  setEftDetailsOpen(!eftDetailsOpen);
                }}>
                  {eftDetailsOpen ? "Hide details" : "Show details"}
                </Button>
              </div>
              {eftDetailsOpen && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">Account name</span>
                    <span className="text-xs font-medium text-foreground">OJ Maluleke</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">Bank</span>
                    <span className="text-xs font-medium text-foreground">Capitec Bank (Savings)</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">Account number</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-foreground select-text">1548176727</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText("1548176727");
                        }}
                        aria-label="Copy account number"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">Branch code</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-foreground select-text">470010</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText("470010");
                        }}
                        aria-label="Copy branch code"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">SWIFT</span>
                    <span className="text-xs font-medium text-foreground">CABLZAJJ</span>
                  </div>
                  <div className="flex items-center justify-between p-3 rounded-md bg-background border border-border">
                    <span className="text-xs text-muted-foreground">Reference</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-foreground select-text">VNT-{product.name}</span>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          navigator.clipboard.writeText(`VNT-${product.name}`);
                        }}
                        aria-label="Copy reference"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                      </Button>
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-2">
                    Use your CPM2 Player ID as the payment reference so we can match your payment. Daily online limit R50k.
                  </p>
                </div>
              )}
            </section>
          </>
        )}

        {/* Order Summary */}
        <section className="panel rounded-xl border border-border p-6">
          <h3 className="text-sm font-semibold text-foreground mb-4">
            Order Summary
          </h3>
          <div className="space-y-3">
            {product && maxQuantity(product.stockQuantity) > 1 && (
              <div className="flex items-center justify-between gap-3 text-[11px]">
                <span className="text-muted-foreground">Quantity</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Buy one fewer"
                    disabled={quantity <= 1 || checkoutBusy}
                    onClick={() => setQuantity((q) => clampQuantity(q - 1, product.stockQuantity))}
                    className="h-11 w-11 rounded-lg border border-border text-lg text-foreground disabled:opacity-40"
                  >
                    −
                  </button>
                  <span className="num w-8 text-center text-sm font-semibold text-foreground" aria-live="polite">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Buy one more"
                    disabled={quantity >= maxQuantity(product.stockQuantity) || checkoutBusy}
                    onClick={() => setQuantity((q) => clampQuantity(q + 1, product.stockQuantity))}
                    className="h-11 w-11 rounded-lg border border-border text-lg text-foreground disabled:opacity-40"
                  >
                    +
                  </button>
                </div>
              </div>
            )}
            <div className="flex justify-between text-[11px]">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="text-foreground">{formatPrice(subtotal, product.currency)}</span>
            </div>
            {onSale && (
              <div className="flex justify-between text-[11px]">
                <span className="text-muted-foreground">{discountLabel}</span>
                <span className="text-ok">-{formatPrice(discountCents, product.currency)}</span>
              </div>
            )}
            <div className="pt-3 border-t border-border flex justify-between text-sm font-semibold text-foreground">
              <span>Total</span>
              <span className="text-primary">{formatPrice(totalCents, product.currency)}</span>
            </div>
            {paymentMethod === "stars" && (
              <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                <span>Telegram Stars (≈)</span>
                <span className="flex items-center gap-1 text-primary">
                  <StarIcon className="w-4 h-4" />
                  {(product?.promoStarsPrice ?? product?.starsPrice) ? (product?.promoStarsPrice ?? product?.starsPrice)! * quantity : approxStarsForCents(totalCents)}
                </span>
              </div>
            )}
          </div>
        </section>

        {error && (
          <p className="mt-3 rounded-md border border-destructive bg-background px-3 py-2 text-xs text-destructive">{error}</p>
        )}

        {checkoutBusy && (
          <StagedProgress variant="vanta" className="mb-3" steps={checkoutSteps} current={checkoutStage} />
        )}

        <Button
          variant="primary"
          type="submit"
          className={`w-full ${!isFormValid ? "cursor-not-allowed" : ""}`}
          disabled={checkoutBusy}
          aria-disabled={!isFormValid}
        >
          {checkoutBusy ? "Processing" : "Confirm Payment"}
        </Button>
      </form>

      <p className="mt-6 flex items-center justify-center gap-2 text-[10px] text-muted-foreground">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><path d="M12 22s8-4 12-16v8"/><path d="M9 12H3v20h18v-20H9z"/></svg>
        Secure Checkout
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="w-3 h-3"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        256-bit SSL Encrypted
      </p>
    </StoreShell>
  );
}
