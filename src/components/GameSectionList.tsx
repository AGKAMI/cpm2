/**
 * Product listing for one sub-catalogue of one game
 * (/store/cpm1/accounts, /store/cpm2/cars, /store/cpm1/services, ...).
 *
 * Sections are resolved from the product itself, not from the category tree,
 * so this works the moment a product is published with the right game+kind --
 * no admin category setup required.
 */

import Link from "next/link";
import type { VantaCategory, VantaProduct } from "@/lib/store/client";
import { BackLink } from "@/components/ui/BackLink";
import { formatPrice } from "@/lib/store/client";
import { approxStarsForCents } from "@/lib/store/pricing";
import { productsForCategory, sectionForCategory, productImageFrameClass } from "@/lib/store/catalogue.ts";
import { CardTags } from "@/components/CardTags";
import { StarIcon } from "@/components/StarIcon";
import { ACCOUNT_OPTIONS_BY_GAME, type AccountTypeOption } from "@/lib/store/covers";

export type SectionKey = "accounts" | "cars" | "services";

export function resolveSection(key: string): SectionKey | null {
  if (key === "accounts" || key === "cars" || key === "services") return key;
  return null;
}

/**
 * Which products belong to this section, for this game.
 *
 * Sections are an EXPLICIT product kind, never a name match: guessing services
 * from the product name swept real cars (Toyota Fortuner) into the services
 * shelf. So services = kind 'service', accounts = kind 'account', and cars is
 * the default catch-all for everything else in that game.
 */
export function productsForSection(
  products: VantaProduct[],
  game: "cpm1" | "cpm2",
  section: SectionKey,
): VantaProduct[] {
  const inGame = products.filter((p) => (p.game ?? "cpm2") === game && p.isPublished);
  // KAMI's standing rule: a product whose image does not render is NOT shown.
  // An imageless card is a broken card — it is hidden here, not prettied with
  // a placeholder. (coverUrl is set by the page's cover enrichment; products
  // with no published media, or a data-URL cover the CDN cannot proxy, have
  // none.)
  const visible = inGame.filter((p) => Boolean((p as { coverUrl?: string | null }).coverUrl));
  if (section === "accounts") return visible.filter((p) => p.kind === "account");
  if (section === "services") return visible.filter((p) => p.kind === "service");
  // cars = the rest of the game's catalogue
  return visible.filter((p) => p.kind !== "account" && p.kind !== "service");
}

function tokenHit(text: string, token: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${token}([^a-z0-9]|$)`, "i").test(text);
}

/** An account product belongs to an account-type option when the type's
 *  token appears in the product name or its category's name/slug — the
 *  types are sold under those names ("Anime Account", "…50M + 500K…"). */
function productMatchesAccountType(
  product: VantaProduct,
  option: AccountTypeOption,
  categories: VantaCategory[],
): boolean {
  const category = categories.find((c) => c.id === product.categoryId);
  const texts = [product.name, category?.name ?? "", category?.slug ?? ""];
  if (option.exclude?.some((t) => texts.some((x) => tokenHit(x, t)))) return false;
  return option.tokens.some((t) => texts.some((x) => tokenHit(x, t)));
}

const SECTION_META: Record<SectionKey, { title: string; blurb: string }> = {
  accounts: {
    title: "Accounts",
    blurb: "Ready-to-play accounts, delivered instantly.",
  },
  cars: { title: "Cars", blurb: "The car catalogue for this game." },
  services: {
    title: "Services",
    blurb: "Work done on your account: injections, callipers, headlights and more.",
  },
};

export function GameSectionList({
  game,
  section,
  products,
  categories = [],
  activeCategorySlug,
  activeType,
}: {
  game: "cpm1" | "cpm2";
  section: SectionKey;
  products: VantaProduct[];
  /** Categories for THIS game only, supplied by the server page. */
  categories?: VantaCategory[];
  activeCategorySlug?: string;
  /** Account-type filter (accounts sections), from ?type=. */
  activeType?: string;
}) {
  const meta = SECTION_META[section];
  const inSection = productsForSection(products, game, section);
  // Accounts are sold by account type in both games (CPM1: four types,
  // CPM2: the single 50M + 20-24K spec); every other section lists its
  // products straight.
  const accountOptions = section === "accounts" ? ACCOUNT_OPTIONS_BY_GAME[game] : [];
  const showAccountTypes = accountOptions.length > 0;
  const activeOption = showAccountTypes
    ? accountOptions.find((o) => o.slug === activeType)
    : undefined;
  const typeFiltered = activeOption
    ? inSection.filter((p) => productMatchesAccountType(p, activeOption, categories))
    : inSection;
  const activeCategory = categories.find((c) => c.slug === activeCategorySlug);
  const items = activeCategory
    ? productsForCategory(typeFiltered, activeCategory)
    : typeFiltered;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24">
      {/* Page title block — NOT a <header>: the app header lives only in StoreShell. */}
      <div className="py-6">
        <BackLink href={`/store/${game}`} label={game === "cpm1" ? "CPM 1" : "CPM 2"} className="mb-3" />
        <h1 className="mt-3 text-2xl font-bold text-foreground">{meta.title}</h1>
        <p className="mt-1 text-[12px] text-ink-faint">{meta.blurb}</p>
      </div>

      {showAccountTypes && (
        <nav aria-label="Account types" className="mb-5 grid grid-cols-2 gap-3">
          {accountOptions.map((option) => {
            const active = activeOption?.slug === option.slug;
            return (
              <Link
                key={option.slug}
                href={active ? `/store/${game}/${section}` : `/store/${game}/${section}?type=${option.slug}`}
                aria-current={active ? "true" : undefined}
                className={`group overflow-hidden rounded-2xl border bg-secondary text-left transition-colors ${
                  active ? "border-primary" : "border-border hover:border-primary/60"
                }`}
              >
                <span className="relative block aspect-[16/9] w-full overflow-hidden bg-background">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={option.image}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 to-transparent"
                  />
                </span>
                <span className="block px-3 py-2.5">
                  <span className="block text-[12px] font-bold leading-tight text-foreground">
                    {option.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-ink-faint">
                    {option.blurb}
                  </span>
                </span>
              </Link>
            );
          })}
        </nav>
      )}

      {categories.length > 0 && (
        <nav aria-label="Categories" className="mb-4 flex flex-wrap gap-2">
          <Link
            href={`/store/${game}/${section}`}
            className={`rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${
              activeCategory
                ? "border-border text-muted-foreground"
                : "border-primary bg-primary/10 text-foreground"
            }`}
          >
            All
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`/store/${game}/${sectionForCategory(products, cat)}?category=${encodeURIComponent(cat.slug)}`}
              className={`rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${
                activeCategorySlug === cat.slug
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:border-primary/60"
              }`}
            >
              {cat.name}
            </Link>
          ))}
        </nav>
      )}

      {items.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-[12px] text-ink-faint">
          Nothing listed here yet.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {items.map((p) => {
            const soldOut = p.stockQuantity <= 0;
            const priceCents = p.promoPriceCents ?? p.basePriceCents;
            const stars =
              p.promoPriceCents != null
                ? (p.promoStarsPrice ?? approxStarsForCents(p.promoPriceCents))
                : (p.starsPrice ?? approxStarsForCents(p.basePriceCents));
            return (
              <li key={p.id}>
                <Link
                  href={`/store/products/${p.id}`}
                  className={`flex h-full flex-col overflow-hidden rounded-xl border transition-colors ${
                    // SOLD OUT turns the whole card red — it wins over the
                    // promo metal: an unavailable promoted car reads as
                    // red first, and its promotion tag disappears.
                    soldOut
                      ? ""
                      : p.promo
                        ? "promo-metal-card hover:brightness-110"
                        : "border-border bg-background hover:border-primary/60"
                  }`}
                  style={
                    soldOut
                      ? {
                          // The red sold-out card: the theme's destructive
                          // colour, inline (the project hand-rolls destructive
                          // utilities; the opacity variants do not exist).
                          borderColor: "var(--destructive)",
                          background:
                            "color-mix(in oklab, var(--destructive) 12%, transparent)",
                        }
                      : p.promo
                        ? {
                            // The promotion's Primary colour becomes the
                            // card's brushed metal (--promo-metal), NOT a
                            // flat background wash.
                            ["--promo-metal" as string]: p.promo.backgroundColor,
                          }
                        : undefined
                  }
                >
                  <div className={`relative ${productImageFrameClass(game)} w-full overflow-hidden border-b ${p.promo && !soldOut ? "promo-metal-media" : "border-border bg-secondary"}`}>
                    {/* Only products whose image renders reach this list. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {/* object-contain: the whole poster shows, never cropped */}
                    <img src={p.coverUrl ?? ""} alt={p.name} className="h-full w-full object-contain" />
                    <CardTags
                      className="absolute left-2 top-2 z-20"
                      soldOut={soldOut}
                      isNew={p.isNew}
                      promoted={Boolean(p.promo)}
                      pillColor={p.promo?.pillColor}
                      onSale={p.isSale}
                      featured={p.isFeatured}
                    />
                    {soldOut && (
                      <div
                        aria-hidden
                        className="absolute inset-0 mix-blend-multiply"
                        style={{ background: "var(--destructive)", opacity: 0.25 }}
                      />
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-1 p-2.5">
                    <span className="line-clamp-2 text-[11px] font-bold leading-tight text-foreground">
                      {p.name}
                    </span>
                    <span
                      className={`mt-auto text-[11px] font-bold tabular-nums ${
                        soldOut ? "" : "text-foreground"
                      }`}
                      style={soldOut ? { color: "var(--destructive)" } : undefined}
                    >
                      {soldOut ? (
                        "SOLD OUT"
                      ) : (
                        <>
                          {formatPrice(priceCents, p.currency)}
                          {stars ? (
                            <span
                              className="ml-1 inline-flex items-center gap-0.5"
                              title="Telegram Stars"
                            >
                              <StarIcon className="h-3 w-3" />
                              {stars}
                            </span>
                          ) : null}
                        </>
                      )}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
