"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useStoreAuth } from "@/components/StoreAuthGate";
import { vantaApi, formatPrice, type VantaProduct } from "@/lib/store/client";
import { approxStarsForCents } from "@/lib/store/pricing";
import { StoreShell } from "@/components/StoreShell";
import { AccountNotice } from "@/components/AccountNotice";
import { PageHeading } from "@/components/PageHeading";
import { Button } from "@/components/ui/Button";
import { addToCartLocal } from "@/lib/store/cart-client";
import { productImageFrameClass, productImageSize } from "@/lib/store/catalogue";
import { ProductSkeleton } from "@/components/skeleton";
import { CartPlusIcon } from "@/components/ui/icons";
import { StarIcon } from "@/components/StarIcon";

const EXCLUSIVITY_LABELS: Record<string, string> = {
  limited_edition: "Limited Edition",
  one_of_one: "One of One",
  standard: "Standard Build",
};

const SPEC_ROWS: Array<{
  key: keyof VantaProduct | "airSuspension" | "unlockedBodykits";
  label: string;
  fmt: (v: VantaProduct) => string;
}> = [
  { key: "specHp", label: "Power", fmt: (p) => (p.specHp ? `${p.specHp} hp` : "—") },
  { key: "specTopSpeed", label: "Top speed", fmt: (p) => (p.specTopSpeed ? `${p.specTopSpeed} km/h` : "—") },
  { key: "specZeroHundred", label: "0–100 km/h", fmt: (p) => p.specZeroHundred ?? "—" },
  { key: "specDrive", label: "Drive", fmt: (p) => p.specDrive ?? "—" },
  { key: "airSuspension", label: "Air suspension", fmt: (p) => (p.airSuspension ? "Included" : "—") },
  { key: "unlockedBodykits", label: "Bodykit unlocks", fmt: (p) => (p.unlockedBodykits ? "Yes" : "—") },
];

/** Stars paid (verified, Stars method) that unlocks lifetime free access. */
const LOYALTY_THRESHOLD_STARS = 500;

/** The price this page displays: the promotion's price when a live product
 *  promotion is attached (its actual price changes, per the promotion), else
 *  the product's own price after its own discount. */
function promoAwarePrice(product: VantaProduct): number {
  if (product.promo && product.promo.discountPercent > 0) {
    const base =
      product.discountPercent > 0
        ? Math.round((product.basePriceCents * (100 - product.discountPercent)) / 100)
        : product.basePriceCents;
    return Math.round((base * (100 - product.promo.discountPercent)) / 100);
  }
  if (product.promoPriceCents != null) return product.promoPriceCents;
  return product.basePriceCents;
}

export function ProductPageClient({
  productId,
  storeStats,
}: {
  productId: string;
  storeStats?: { soldCount: number; activeListings: number; totalStock: number } | null;
}) {

  const [product, setProduct] = useState<VantaProduct | null>(null);
  const [media, setMedia] = useState<{ publicUrl: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  // Buying is members-only (user request): guests browse, accounts buy.
  const authed = useStoreAuth();
  const router = useRouter();
  const requireAuth = useCallback((): boolean => {
    if (authed === true) return true;
    router.push("/store/profile");
    return false;
  }, [authed, router]);
  const [carouselWidth, setCarouselWidth] = useState(0);
  const [cartAdded, setCartAdded] = useState(false);
  const cartAddTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Loyalty is DERIVED, not a stored balance: stars actually paid on verified
  // orders, converted with the same pricing the shop uses. Anonymous visitors
  // (no resolvable customer) get no bar rather than a fake one.
  const [loyaltyStars, setLoyaltyStars] = useState<number | null>(null);
  const carouselRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Loyalty: stars paid on THIS customer's verified orders.
    fetch("/api/store/orders")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const orders = data?.orders ?? [];
        if (!Array.isArray(orders) || orders.length === 0) {
          setLoyaltyStars(null);
          return;
        }
        const starsCents = orders
          .filter((o: { paymentState?: string; paymentMethod?: string }) =>
            o.paymentState === "verified" && o.paymentMethod === "stars")
          .reduce((sum: number, o: { amountCents?: number }) => sum + Number(o.amountCents ?? 0), 0);
        setLoyaltyStars(approxStarsForCents(starsCents));
      })
      .catch(() => setLoyaltyStars(null));
    const t = setTimeout(async () => {
      try {
        const [pRes, mRes] = await Promise.all([
          vantaApi.products({}),
          vantaApi.media(Number(productId)),
        ]);
        const p = pRes.products.find((x) => x.id === Number(productId));
        if (!p) return;
        setProduct(p);
        setMedia(mRes.media.map((m) => ({ publicUrl: m.publicUrl })));
      } catch {
        // swallowed — page stays in loading
      } finally {
        setLoading(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [productId]);

  // Track carousel width in state — refs must not be read during render.
  useEffect(() => {
    const el = carouselRef.current;
    if (loading || !el) return;
    const observer = new ResizeObserver(() => setCarouselWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [loading]);

  const translateX = activeImage * -carouselWidth;

  if (loading)
    return (
      <StoreShell>
        <ProductSkeleton />
      </StoreShell>
    );
  if (!product) return <StoreShell><p className="text-muted-foreground">Vehicle not found.</p></StoreShell>;
  const displayPriceCents = promoAwarePrice(product);


  const exclusivityLabel = EXCLUSIVITY_LABELS[product.exclusivity] ?? product.exclusivity;
  const isExclusive = product.exclusivity !== "standard";
  const cover = media[0]?.publicUrl;

  return (
    <StoreShell>
      {/* No price in the heading: it already sits in the details panel
          and the purchase panel below the image — a third copy above
          the image was pure eyebrow duplication (user request). */}
      <PageHeading folio="01" title={product.name} backHref="/store" />

      {/* Hero image carousel */}
      <section className="mb-6 px-4">
        {/* The frame takes the product's own game image size (CPM1 square,
            CPM2 2096×1168), so object-contain shows the art in FULL at its
            natural height — no crop, no letterbox bands. */}
        <div
          ref={carouselRef}
          className={`relative ${productImageFrameClass(product.game)} rounded-[28px] overflow-hidden border border-border bg-secondary`}
        >
          <div
            className="flex transition-transform duration-500 ease-in-out"
            style={{ transform: `translateX(${translateX}px)` }}
          >
            {media.length === 0 && (
              // No media rows for this product: show its cover when it has
              // one, else an honest placeholder — never a silent empty box.
              <div className="relative w-full shrink-0 h-full">
                {product.coverUrl ? (
                  <Image
                    src={product.coverUrl}
                    alt={product.name}
                    className={`h-full w-full object-contain ${product.stockQuantity === 0 ? "out-of-stock-media" : ""}`}
                    width={productImageSize(product.game).width}
                    height={productImageSize(product.game).height}
                    sizes="(max-width: 768px) 100vw, 900px"
                    style={{ objectFit: "contain" }}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-secondary text-2xl font-bold text-ink-faint">
                    {product.name.charAt(0)}
                  </div>
                )}
              </div>
            )}
            {media.map((m, i) => (
              <div key={i} className="relative w-full shrink-0 h-full">
                <Image
                  src={m.publicUrl}
                  alt={product.name}
                  className={`h-full w-full object-contain ${product.stockQuantity === 0 ? "out-of-stock-media" : ""}`}
                  loading={i === 0 ? "eager" : "lazy"}
                  priority={i === 0}
                  width={productImageSize(product.game).width}
                  height={productImageSize(product.game).height}
                  sizes="(max-width: 768px) 100vw, 900px"
                  style={{ objectFit: "contain" }}
                />
              </div>
            ))}
          </div>
          {media.length > 1 && (
            <>
              <button
                onClick={() => setActiveImage((a) => (a > 0 ? a - 1 : media.length - 1))}
                className="absolute left-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-ink/60 flex items-center justify-center text-ink hover:bg-ink/80 transition-colors"
                aria-label="Previous image"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m15 18-6-6 6-6" />
                </svg>
              </button>
              <button
                onClick={() => setActiveImage((a) => (a < media.length - 1 ? a + 1 : 0))}
                className="absolute right-4 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-background/60 flex items-center justify-center text-foreground hover:bg-background/80 transition-colors"
                aria-label="Next image"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex gap-1.5">
                {media.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setActiveImage(i)}
                    className={`w-2 h-2 rounded-full transition-colors ${i === activeImage ? "bg-gold w-5" : "bg-background/30"}`}
                    aria-label={`Image ${i + 1}`}
                  />
                ))}
              </div>
            </>
          )}
          <div className="absolute top-4 left-4 z-10 flex flex-col gap-1">
            {isExclusive && (
                          <span className="rounded-full px-3 py-1.5 border border-abs-gold bg-background text-foreground text-[10px] font-bold uppercase tracking-[0.15em]">
                            {exclusivityLabel}
                          </span>
                        )}
                        {product.isNew && (
                          <span className="rounded-full px-3 py-1.5 border border-blue-500 bg-background text-foreground text-[10px] font-bold uppercase tracking-[0.15em]">
                            New
                          </span>
                        )}
                        {product.isSale && (
                          <span className="rounded-full px-3 py-1.5 border border-red-500 bg-background text-foreground text-[10px] font-bold uppercase tracking-[0.15em]">
                            Sale
                          </span>
                        )}
                        {product.isFeatured && (
                          <span className="rounded-full px-3 py-1.5 border border-abs-gold bg-background text-foreground text-[10px] font-bold uppercase tracking-[0.15em]">
                            Featured
                          </span>
                        )}
                        {product.stockQuantity === 0 && (
              <span className="rounded-full px-3 py-1.5 border border-destructive bg-background text-foreground text-[10px] font-bold uppercase tracking-[0.15em]">
                Sold out
              </span>
            )}
          </div>
        </div>
      </section>

      <div className="grid gap-6 px-4">
        {/* Left column: details */}
        <div className="flex flex-col gap-6">
          <section
            className={`panel rounded-xl border border-border p-6 ${product.promo ? "promo-card" : ""}`}
            style={
              product.promo
                ? {
                    background: `linear-gradient(160deg, ${product.promo.backgroundColor}, ${product.promo.accentColor}22)`,
                    borderColor: product.promo.accentColor,
                  }
                : undefined
            }
          >
            <div className="flex items-baseline justify-between gap-2 mb-5">
              <span className="flex items-center gap-2 flex-wrap">
                <span className="text-2xl font-bold text-primary">
                  {formatPrice(displayPriceCents, product.currency)}
                </span>
                <span className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-sm font-bold text-foreground tabular-nums" title="Telegram Stars"><StarIcon className="w-4 h-4" />{product.promoStarsPrice ?? product.starsPrice ?? approxStarsForCents(displayPriceCents)}</span>
                {product.promo && (
                  <span className="promo-pill" style={{ ["--pill-hue" as string]: product.promo.pillColor }}>
                    Promoted
                  </span>
                )}
              </span>
              {isExclusive && (
                <span className="text-[10px] uppercase tracking-[0.15em] text-[#17120a] bg-abs-gold px-2 py-0.5 rounded font-extrabold">
                  {exclusivityLabel}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2 pb-5 border-b border-border">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Stock</span>
              <span
                className={`text-sm font-medium ${
                  product.stockQuantity === 0 ? "text-destructive" : "text-foreground"
                }`}
              >
                {product.stockQuantity === 0
                  ? "Sold out"
                  : `${product.stockQuantity.toLocaleString("en-ZA")} unit${
                      product.stockQuantity === 1 ? "" : "s"
                    } in stock`}
              </span>
            </div>

          </section>

          {product.description && (
            <section className="panel rounded-xl border border-border p-6">
              <h3 className="text-sm font-semibold text-foreground mb-3">Description</h3>
              <p className="text-sm leading-relaxed text-ink-soft">{product.description}</p>
            </section>
          )}
        </div>

        {/* Right column: purchase */}
        <div className="flex flex-col gap-6">
          <section
            className="panel rounded-xl border border-border p-6 sticky sm:top-6"
            style={{ position: "sticky", bottom: "1rem", top: "auto" }}
          >
            <h3 className="text-sm font-semibold text-foreground mb-4">
              Purchase
            </h3>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-muted-foreground">
                  {product.kind === "account" ? "Account" : "Vehicle"}
                </span>
                <span className="text-sm font-medium text-foreground">{product.name}</span>
              </div>
              <div className="flex items-baseline justify-between gap-2 pt-3 border-t border-border">
                <span className="text-xs text-muted-foreground">Total</span>
                <span className="text-xl font-bold text-primary">{formatPrice(displayPriceCents, product.currency)}</span>
              </div>
            </div>
            {/* The wrapper must be a block that fills the width. A bare <a> is
                inline and collapses to line-height (21px), so the 48px Button
                overflows its own clickable box and the hit area misses the
                visible button. */}
            {product.stockQuantity === 0 ? (
              <Button
                variant="primary"
                className="w-full h-12 text-lg font-bold"
                style={{ backgroundColor: "var(--primary)", color: "var(--primary-foreground)" }}
                disabled
              >
                Sold out
              </Button>
            ) : (
              <Link
                href={`/store/checkout/${product.id}`}
                className="block w-full"
                onClick={(e) => {
                  if (!requireAuth()) e.preventDefault();
                }}
              >
                <Button
                  variant="primary"
                  className="w-full h-12 text-lg font-bold"
                  style={{ backgroundColor: "var(--primary)", color: "var(--primary-foreground)" }}
                  disabled={checkoutBusy}
                >
                  {checkoutBusy ? "Processing…" : "Buy now"}
                </Button>
              </Link>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (product.stockQuantity === 0 || checkoutBusy) return;
                if (!requireAuth()) return;
                if (cartAddTimer.current) clearTimeout(cartAddTimer.current);
                void addToCartLocal(product.id, 1);
                setCartAdded(true);
                cartAddTimer.current = setTimeout(() => {
                  setCartAdded(false);
                  cartAddTimer.current = null;
                }, 1800);
              }}
              disabled={product.stockQuantity === 0 || checkoutBusy}
              className={`cart-add-btn relative w-full h-10 text-xs font-bold mt-2 border rounded-lg overflow-hidden ${product.stockQuantity === 0 ? "border-input bg-background text-foreground cursor-not-allowed" : cartAdded ? "is-added border-gold bg-gold text-[#14100a]" : "border-gold/70 bg-transparent text-ink hover:bg-gold/10 transition-all cursor-pointer"}`}
              aria-label={cartAdded ? "Added to cart" : `Add ${product.name} to cart`}
              aria-live="polite"
            >
              {product.stockQuantity === 0 ? (
                "Sold out"
              ) : (
                <>
                  <span
                    className={`cart-add-icon absolute inset-0 flex items-center justify-center gap-2 transition-[opacity,transform] duration-200 ${cartAdded ? "opacity-0 scale-90" : "opacity-100"}`}
                  >
                    <CartPlusIcon className="w-4 h-4" />
                    Add to cart
                  </span>
                  <span
                    className={`cart-add-label transition-[opacity,transform] duration-200 ${cartAdded ? "opacity-100 scale-100" : "opacity-0 scale-90"}`}
                    style={{ inset: 0, display: "flex", alignItems: "center", justifyContent: "center", right: "auto", top: "auto", transform: cartAdded ? "scale(1)" : "scale(0.9)" }}
                    aria-hidden={!cartAdded}
                  >
                    Added to cart
                  </span>
                </>
              )}
            </button>
            <p className="mt-4 text-[10px] text-muted-foreground text-center">
              Secured checkout · EFT, PayFast or Telegram Stars
            </p>
          </section>

          {/* Account-management warning — only for credential-delivered stock */}
          {product?.kind === "account" ? <AccountNotice /> : null}

          {/* Store statistics — real counts, computed server-side */}
          {storeStats ? (
            <section className="mt-6 grid grid-cols-3 gap-2">
              {[
                { label: "Sold", value: storeStats.soldCount },
                { label: "Listings", value: storeStats.activeListings },
                { label: "In stock", value: storeStats.totalStock },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-border bg-background py-3 text-center"
                >
                  <p className="text-lg font-bold text-foreground">
                    {stat.value.toLocaleString("en-ZA")}
                  </p>
                  <p className="text-[11px] text-ink-soft">{stat.label}</p>
                </div>
              ))}
            </section>
          ) : null}

          {/* Loyalty — derived from real Stars spend; the threshold unlocks lifetime free */}
          {loyaltyStars !== null ? (
            <section className="mt-4 rounded-xl border border-border bg-background p-4">
              <div className="mb-2 flex items-baseline justify-between">
                <p className="text-sm font-semibold text-foreground">Lifetime free access</p>
                <p className="text-xs text-ink-soft">
                  {Math.min(loyaltyStars, LOYALTY_THRESHOLD_STARS)} / {LOYALTY_THRESHOLD_STARS} stars
                </p>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{
                    width: `${Math.min(100, (loyaltyStars / LOYALTY_THRESHOLD_STARS) * 100)}%`,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] text-ink-soft">
                {loyaltyStars >= LOYALTY_THRESHOLD_STARS
                  ? "Unlocked. You have lifetime free access."
                  : `${Math.max(0, LOYALTY_THRESHOLD_STARS - loyaltyStars)} more stars to unlock lifetime free access.`}
              </p>
            </section>
          ) : null}
        </div>
      </div>
    </StoreShell>
  );
}
