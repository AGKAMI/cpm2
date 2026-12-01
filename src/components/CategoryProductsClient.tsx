/**
 * CategoryProductsClient — a category's product list, reference-style:
 * compact grid cards (max 5 per row, wrapping), image, name, price with stars
 * inline, units in stock, and a direct "Buy now" on every card (checkout
 * straight from the list, like the reference store).
 */

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { StoreShell } from "@/components/StoreShell";
import { formatPrice, type VantaProduct } from "@/lib/store/client";
import { approxStarsForCents } from "@/lib/store/pricing";
import { productImageFrameClass } from "@/lib/store/catalogue";
import { AccountNotice } from "@/components/AccountNotice";
import { CardTags } from "@/components/CardTags";
import { StarIcon } from "@/components/StarIcon";
import { useStoreAuth } from "@/components/StoreAuthGate";

export function CategoryProductsClient({
  categoryName,
  game,
  products,
}: {
  categoryName: string;
  game?: "cpm1" | "cpm2";
  products: VantaProduct[];
}) {
  // Buy-now is members-only (user request): guests browse, accounts buy.
  const authed = useStoreAuth();
  const router = useRouter();
  return (
    <StoreShell dock={null}>
      <section className="px-4 py-4">
        <div className="mb-3 flex items-baseline justify-between">
          <h1 className="text-lg font-bold text-foreground">{categoryName}</h1>
          {game ? (
            <span className="text-[10px] uppercase tracking-wide text-ink-faint">
              {game === "cpm1" ? "CPM 1" : "CPM 2"}
            </span>
          ) : null}
        </div>

        {products.length === 0 ? (
          <p className="rounded-md border border-border bg-background p-6 text-center text-sm text-ink-soft">
            Nothing on this shelf yet — check back soon.
          </p>
        ) : (
          /* Max 5 cards per row; extra cards append to the next row.
             2-up on phones (like the reference store), scaling to 5 on wide. */
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {products.map((p) => {
              const displayPriceCents =
                p.promoPriceCents ??
                (p.discountPercent > 0
                  ? Math.round((p.basePriceCents * (100 - p.discountPercent)) / 100)
                  : p.basePriceCents);
              const stars = p.promoStarsPrice ?? p.starsPrice ?? approxStarsForCents(displayPriceCents);
              const soldOut = p.stockQuantity === 0;
              return (
                <article
                  key={p.id}
                  className={`flex flex-col overflow-hidden rounded-xl border ${
                    p.promo && !soldOut
                      ? "promo-metal-card"
                      : "border-border bg-background"
                  }`}
                  style={
                    p.promo && !soldOut
                      ? {
                          // Brushed metal in the promotion's Primary
                          // colour — never a flat background wash.
                          ["--promo-metal" as string]: p.promo.backgroundColor,
                        }
                      : undefined
                  }
                >
                  <Link
                    href={`/store/products/${p.id}`}
                    className={`relative block ${productImageFrameClass(p.game ?? game)} overflow-hidden border-b ${p.promo && !soldOut ? "promo-metal-media" : "border-border bg-secondary"}`}
                  >
                    <CardTags
                      className="absolute left-2 top-2 z-20"
                      soldOut={soldOut}
                      isNew={p.isNew}
                      promoted={Boolean(p.promo)}
                      pillColor={p.promo?.pillColor}
                      onSale={p.isSale}
                      featured={p.isFeatured}
                    />
                    {p.coverUrl ? (
                      <img
                        src={p.coverUrl}
                        alt={p.name}
                        className="h-full w-full object-contain"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-2xl font-bold text-ink-faint">
                        {p.name.charAt(0)}
                      </div>
                    )}
                  </Link>
                  <div className="flex flex-1 flex-col p-2.5">
                    <Link href={`/store/products/${p.id}`} className="min-w-0">
                      <h2 className="truncate text-xs font-semibold text-foreground" title={p.name}>
                        {p.name}
                      </h2>
                    </Link>
                    <p className="mt-0.5 text-[11px] text-ink-soft">
                      {soldOut
                        ? "Sold out"
                        : `${p.stockQuantity.toLocaleString("en-ZA")} unit${p.stockQuantity === 1 ? "" : "s"} in stock`}
                    </p>
                    {p.kind === "account" ? <AccountNotice compact /> : null}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-1 pt-2">
                      <span className="text-sm font-bold text-foreground">
                        {formatPrice(displayPriceCents, p.currency)}
                        {stars ? (
                          <span
                            className="ml-1 inline-flex items-center gap-0.5 text-[11px] font-normal text-ink-soft"
                            title="Telegram Stars"
                          >
                            <StarIcon className="h-3 w-3" />
                            {stars}
                          </span>
                        ) : null}
                      </span>
                      {soldOut ? (
                        <span className="rounded-md bg-secondary px-2.5 py-1 text-[11px] font-medium text-ink-faint">
                          Sold out
                        </span>
                      ) : (
                        <Link
                          href={`/store/checkout/${p.id}`}
                          className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-white"
                          onClick={(e) => {
                            if (authed !== true) {
                              e.preventDefault();
                              router.push("/store/profile");
                            }
                          }}
                        >
                          Buy now
                        </Link>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </StoreShell>
  );
}
