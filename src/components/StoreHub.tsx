/**
 * Store home — a HUB, not a shop window.
 *
 * Per spec: no products render here. The customer picks a game first, then a
 * sub-catalogue, and only then sees listings. This page carries the identity
 * block (greeting + balance), the game picker, and the discovery shelves
 * (promotions / notifications / new arrivals).
 *
 * Product listing lives behind:
 *   /store/cpm2 -> accounts | cars
 *   /store/cpm1 -> accounts | cars | services
 */

"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { VantaProduct, VantaCategory } from "@/lib/store/client";
import { formatPrice } from "@/lib/store/client";
import { approxStarsForCents } from "@/lib/store/pricing";
import { sectionForCategory, productImageFrameClass } from "@/lib/store/catalogue";
import { Modal } from "@/components/ui/Modal";
import { WalletHeader } from "@/components/WalletHeader";
import { CardTags } from "@/components/CardTags";
import { CoverArt } from "@/components/CoverArt";
import { StarIcon } from "@/components/StarIcon";
import { GAME_COVER_PANELS, SUPPORT_COVER_PANELS, type CoverPanel } from "@/lib/store/covers";

/** The hub is NOT a shop window, so it does not take StoreHomeData -- it needs
 *  the raw catalogue to derive its discovery shelves plus the promotions feed. */
export type StoreHubData = {
  products: VantaProduct[];
  categories: VantaCategory[];
};

function greeting(): string {
  // SAST is UTC+2; the host clock is the authority, this only buckets the hour.
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function GameTile({
  href,
  onClick,
  label,
  subtitle,
  coverPanels,
  active,
  children,
  className,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  subtitle?: string;
  coverPanels?: CoverPanel[];
  active?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  // Image-led game card (cover art on top, name + count below); tiles
  // without art fall back to the compact icon tile. The cover is a collage
  // of the game's own option covers — one panel per section inside it.
  if (coverPanels) {
    const card = (
      <>
        <span className="relative block aspect-[16/9] w-full overflow-hidden bg-background">
          <CoverArt panels={coverPanels} />
          <span
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/50 to-transparent"
          />
        </span>
        <span className="flex items-center justify-between gap-2 px-4 py-3">
          <span className="min-w-0">
            <span className="block truncate text-base font-bold">{label}</span>
            {subtitle ? (
              <span className="mt-0.5 block truncate text-xs text-ink-soft">{subtitle}</span>
            ) : null}
          </span>
          <span aria-hidden="true" className="shrink-0 text-ink-faint">
            →
          </span>
        </span>
      </>
    );
    const cardClass = `group block overflow-hidden rounded-3xl border text-left shadow-sm transition-colors ${
      active
        ? "border-primary bg-secondary text-foreground"
        : "border-border bg-secondary text-foreground hover:border-primary"
    } ${className ?? ""}`;
    return onClick ? (
      <button type="button" onClick={onClick} className={cardClass} aria-label={label}>
        {card}
      </button>
    ) : (
      <Link href={href!} className={cardClass}>
        {card}
      </Link>
    );
  }

  const base = `flex flex-col items-center justify-center gap-3 rounded-2xl border px-3 py-6 text-center transition-colors ${
    active
      ? "border-primary bg-primary/10 text-foreground"
      : "border-border bg-secondary text-foreground hover:border-primary/60"
  } ${className ?? ""}`;
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={base}
        aria-label={label}
      >
        <span className="text-ink-soft">{children}</span>
        <span className="text-[11px] font-bold">{label}</span>
      </button>
    );
  }
  return (
    <Link
      href={href!}
      className={base}
    >
      <span className="text-ink-soft">{children}</span>
      <span className="text-[11px] font-bold">{label}</span>
    </Link>
  );
}

/** SVG inline so no emoji-as-control (USER.md: UI icons are never emoji). */
function IconGamepad() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M6 12h4M8 10v4M15 11h.01M18 13h.01" strokeLinecap="round" />
      <rect x="2" y="6" width="20" height="12" rx="5" />
    </svg>
  );
}

function IconHeadset() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4 14v-2a8 8 0 0 1 16 0v2" strokeLinecap="round" />
      <rect x="2" y="13" width="4" height="6" rx="2" />
      <rect x="18" y="13" width="4" height="6" rx="2" />
    </svg>
  );
}

function IconWallet() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="2" y="6" width="20" height="13" rx="3" />
      <path d="M2 10h20" />
    </svg>
  );
}

function IconPin() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}

function IconBell() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M18 15V10a6 6 0 1 0-12 0v5l-2 3h16l-2-3Z" strokeLinecap="round" />
      <path d="M10 21h4" strokeLinecap="round" />
    </svg>
  );
}

function IconCart() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="9" cy="20" r="1.6" />
      <circle cx="18" cy="20" r="1.6" />
      <path d="M2 3h3l3 12h11l2-8H6" strokeLinecap="round" />
    </svg>
  );
}

function IconGlobe() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3.5 3 14 0 18-3-4-3-14.5 0-18Z" />
    </svg>
  );
}

/** A labelled shelf row. Content is passed in so the home page stays a hub. */
function Shelf({ title, actionHref, actionLabel, children }: {
  title: string;
  actionHref?: string;
  actionLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        {actionHref && actionLabel && (
          <Link
            href={actionHref}
            className="text-[11px] font-bold text-ink-soft hover:text-foreground"
          >
            {actionLabel}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/** Support contact options — open in a dialog when the customer taps Support
 *  from the hub: submit a ticket in-app, or reach the owner on Telegram /
 *  WhatsApp. No username is known for the owner, so Telegram deep-links by
 *  user id (tg://user?id=7036681178). */
function SupportOptions({
  open,
  onClose,
  onSubmitTicket,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitTicket: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Contact support"
      subtitle="Choose how you'd like to reach us."
      width="max-w-md"
    >
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onSubmitTicket();
          }}
          className="flex w-full items-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left text-foreground transition-colors hover:bg-secondary"
        >
          <svg
            className="shrink-0 h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path
              d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <div>
            <div className="font-semibold">Submit a ticket</div>
            <div className="text-xs text-muted-foreground">
              Open a support ticket in the app
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            window.location.href = "tg://user?id=7036681178";
          }}
          className="flex w-full items-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left text-foreground transition-colors hover:bg-secondary"
        >
          <img
            src="/brands/telegram.svg"
            alt=""
            width="24"
            height="24"
            className="shrink-0 h-5 w-5 rounded-md"
            aria-hidden="true"
          />
          <div>
            <div className="font-semibold">Contact owner on Telegram</div>
            <div className="text-xs text-muted-foreground">
              Open a chat with the store owner
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            window.location.href = "https://wa.me/27840820712";
          }}
          className="flex w-full items-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left text-foreground transition-colors hover:bg-secondary"
        >
          <img
            src="/brands/whatsapp.svg"
            alt=""
            width="24"
            height="24"
            className="shrink-0 h-5 w-5"
            aria-hidden="true"
          />
          <div>
            <div className="font-semibold">Contact owner on WhatsApp</div>
            <div className="text-xs text-muted-foreground">
              Message the store owner directly
            </div>
          </div>
        </button>
      </div>
    </Modal>
  );
}

export function StoreHub({ products, categories }: StoreHubData) {
  // Derived shelves, not a second product grid: these are the "new additions"
  // and "promotions" strips, capped so they never read as a shop window.
  const arrivals = products.filter((p) => p.isNew).slice(0, 4);
  const onSale = products.filter((p) => p.isSale).slice(0, 4);
  // Full product cards for every product carrying a LIVE promotion — the
  // homepage's Promoted shelf. Cover required (the listings' no-image rule),
  // in stock, capped so the hub stays a hub.
  const promoted = products
    .filter((p) => p.promo && p.coverUrl && p.stockQuantity > 0)
    .slice(0, 4);
  const router = useRouter();
  const [supportOpen, setSupportOpen] = useState(false);
  const gameCount = (game: "cpm1" | "cpm2"): number =>
    products.filter((p) => (p.game ?? "cpm2") === game).length;

  return (
    <>
      <main className="mx-auto w-full max-w-3xl px-4 pb-24">
      {/* ---------- identity + wallet header (restored) ---------- */}
      <WalletHeader />

      {/* ---------- game picker ---------- */}
      <div className="mb-3 mt-8 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">Your games</h2>
        <span className="rounded-full border border-border bg-secondary px-3 py-1 text-xs font-semibold text-ink-soft">
          2 games
        </span>
      </div>
      <nav aria-label="Browse" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <GameTile
          href="/store/cpm2"
          label="CPM 2"
          subtitle={`${gameCount("cpm2")} item${gameCount("cpm2") === 1 ? "" : "s"} in the shop`}
          coverPanels={GAME_COVER_PANELS.cpm2}
        >
          <IconGamepad />
        </GameTile>
        <GameTile
          href="/store/cpm1"
          label="CPM 1"
          subtitle={`${gameCount("cpm1")} item${gameCount("cpm1") === 1 ? "" : "s"} in the shop`}
          coverPanels={GAME_COVER_PANELS.cpm1}
        >
          <IconGamepad />
        </GameTile>
        <GameTile
          label="Support"
          subtitle="Tickets, Telegram & WhatsApp"
          coverPanels={SUPPORT_COVER_PANELS}
          onClick={() => setSupportOpen(true)}
          className="col-span-2 sm:col-span-1"
        >
          <IconHeadset />
        </GameTile>
      </nav>

      {/* ---------- admin-created category shelves, scoped by game ----------
          Only categories whose `game` matches reach this shelf (the server
          passes both lists), so a CPM1 category can never appear as CPM2. */}
      {(["cpm2", "cpm1"] as const).map((game) => {
        const gameCategories = categories
          .filter((c) => (c.game ?? "cpm2") === game)
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .slice(0, 6);
        if (gameCategories.length === 0) return null;
        return (
          <Shelf
            key={game}
            title={`${game === "cpm1" ? "CPM 1" : "CPM 2"} categories`}
            actionHref={`/store/${game}`}
            actionLabel="Browse"
          >
            <ul className="grid gap-2 sm:grid-cols-2">
              {gameCategories.map((cat) => (
                <li key={cat.id}>
                  <Link
                    href={`/store/${game}/${sectionForCategory(products, cat)}?category=${encodeURIComponent(cat.slug)}`}
                    className="flex items-center gap-2 rounded-xl border border-border bg-secondary px-3 py-2 text-xs font-bold text-foreground hover:border-primary/60"
                  >
                    {cat.imageUrl ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={cat.imageUrl} alt="" className="h-7 w-7 rounded-md object-cover" />
                    ) : null}
                    <span className="truncate">{cat.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Shelf>
        );
      })}

      {/* ---------- Promoted: FULL product cards, promo styling ---------- */}
      {promoted.length > 0 && (
        <Shelf
          title="Promoted"
          actionHref="/store/cpm2/cars"
          actionLabel="Browse"
        >
          <ul className="grid grid-cols-2 gap-3">
            {promoted.map((p) => {
              const promo = p.promo!;
              const priceCents = p.promoPriceCents ?? p.basePriceCents;
              const soldOut = p.stockQuantity <= 0;
              return (
                <li key={p.id}>
                  <Link
                    href={`/store/products/${p.id}`}
                    className={`flex h-full flex-col overflow-hidden rounded-xl border transition-colors hover:brightness-110 ${
                      soldOut ? "border-border bg-background" : "promo-metal-card"
                    }`}
                    style={
                      soldOut
                        ? undefined
                        : {
                            // Brushed metal in the promotion's Primary
                            // colour — never a flat background wash.
                            ["--promo-metal" as string]: promo.backgroundColor,
                          }
                    }
                  >
                    <div className={`relative ${productImageFrameClass(p.game)} w-full overflow-hidden border-b ${soldOut ? "border-border bg-secondary" : "promo-metal-media"}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.coverUrl ?? ""}
                        alt={p.name}
                        className={`h-full w-full object-contain ${soldOut ? "out-of-stock-media" : ""}`}
                        loading="lazy"
                      />
                      <CardTags
                        className="absolute left-2 top-2 z-20"
                        soldOut={soldOut}
                        isNew={p.isNew}
                        promoted
                        pillColor={promo.pillColor}
                        onSale={p.isSale}
                        featured={p.isFeatured}
                      />
                    </div>
                    <div className="flex flex-1 flex-col gap-1 p-2.5">
                      <span className="line-clamp-2 text-[11px] font-bold leading-tight text-foreground">
                        {p.name}
                      </span>
                      <span className="mt-auto text-[11px] font-bold tabular-nums text-foreground">
                        {soldOut ? (
                          <span style={{ color: "var(--destructive)" }}>SOLD OUT</span>
                        ) : (
                          formatPrice(priceCents, p.currency)
                        )}
                        {!soldOut && approxStarsForCents(priceCents) ? (
                          <span
                            className="ml-1 inline-flex items-center gap-0.5"
                            title="Telegram Stars"
                          >
                            <StarIcon className="h-3 w-3" />
                            {approxStarsForCents(priceCents)}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Shelf>
      )}

      {/* ---------- discovery shelves (NOT products) ---------- */}
      {onSale.length > 0 && (
        <Shelf
          title="Promotions"
          actionHref="/store/cpm2/cars"
          actionLabel="Manage"
        >
          <ul className="grid gap-3 sm:grid-cols-2">
            {onSale.map((p) => {
              const promo = p.promo ?? null;
              const promoPrice = p.promoPriceCents ?? null;
              return (
                <li key={p.id}>
                  <Link
                    href={`/store/products/${p.id}`}
                    className="flex items-center justify-between gap-3 rounded-2xl border bg-secondary px-4 py-3 text-xs text-foreground hover:border-primary/60"
                    style={promo ? { borderColor: promo.accentColor } : undefined}
                  >
                    <span className="truncate font-bold">
                      {promo && (
                        <span
                          className="promo-pill mr-2"
                          style={{ ["--pill-hue" as string]: promo.pillColor }}
                        >
                          Promoted
                        </span>
                      )}
                      {p.name}
                    </span>
                    {promoPrice != null ? (
                      <span className="shrink-0 tabular-nums text-ok">
                        R {(promoPrice / 100).toFixed(2)}
                      </span>
                    ) : (
                      <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.12em] text-ok">
                        -{p.discountPercent}%
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Shelf>
      )}

      {arrivals.length > 0 && (
        <Shelf title="New additions" actionHref="/store/cpm2/cars" actionLabel="Browse">
          <ul className="grid gap-3 sm:grid-cols-2">
            {arrivals.map((p) => {
              if (!p.coverUrl) return null;
              return (
                <li key={p.id}>
                  <Link
                    href={`/store/products/${p.id}`}
                    className="flex flex-col gap-2 rounded-2xl border border-border bg-secondary p-3 hover:border-primary/60 transition-colors"
                  >
                    <div
                      className={`relative ${productImageFrameClass(
                        p.game ?? "cpm2"
                      )} overflow-hidden rounded-xl border border-border bg-secondary`}
                    >
                      <img
                        src={p.coverUrl}
                        alt={p.name}
                        className="h-full w-full object-contain"
                      />
                      <CardTags
                        className="absolute left-2 top-2 z-20"
                        soldOut={p.stockQuantity <= 0}
                        isNew={p.isNew}
                        promoted={Boolean(p.promo)}
                        pillColor={p.promo?.pillColor}
                        onSale={p.isSale}
                        featured={p.isFeatured}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="truncate font-bold text-sm">
                        {p.name}
                      </span>
                      <span className="tabular-nums text-ink-soft text-xs">
                        R {(p.basePriceCents / 100).toFixed(2)}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Shelf>
      )}
    </main>
    <SupportOptions
      open={supportOpen}
      onClose={() => setSupportOpen(false)}
      onSubmitTicket={() => router.push("/store/support")}
    />
    </>
  );
}
