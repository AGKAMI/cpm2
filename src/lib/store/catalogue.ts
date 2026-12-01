/**
 * Pure catalogue helpers shared by the admin manager and the storefront.
 *
 * These are intentionally free of React and DB imports: the admin's
 * game/search/category/sort controls and the storefront's category selection
 * are the same rules the tests exercise, so a filter can't drift between UI
 * and verification.
 */

import { effectiveUnitPriceCents } from "./pricing.ts";

export type CardTagKind = "soldout" | "new" | "promoted" | "sale" | "featured";

/** Overlay-tag hierarchy for product cards, in display order. Sold out
 *  dominates: it is the ONLY tag shown, suppressing new/promo/sale —
 *  an unavailable product must not still shout its promotion. Otherwise
 *  NEW first, then PROMOTED, then SALE, then FEATURED, all on one line. */
export function orderedCardTags(input: {
  soldOut?: boolean;
  isNew?: boolean;
  promoted?: boolean;
  onSale?: boolean;
  featured?: boolean;
}): CardTagKind[] {
  if (input.soldOut) return ["soldout"];
  const kinds: CardTagKind[] = [];
  if (input.isNew) kinds.push("new");
  if (input.promoted) kinds.push("promoted");
  if (input.onSale) kinds.push("sale");
  if (input.featured) kinds.push("featured");
  return kinds;
}

export type ProductGame = "cpm1" | "cpm2";
export type GameFilter = "all" | ProductGame;

export type CatalogueFilters = {
  game: GameFilter;
  search: string;
  categoryId: string;
  sort: string;
};

type CatalogueRow = {
  id: number;
  name: string;
  game?: ProductGame;
  categoryId?: number | null;
  basePriceCents: number;
  stockQuantity: number;
};

/**
 * Admin catalogue rows: game separation first, then search and category,
 * then an explicit sort. "all" sees both games; a chosen game never leaks
 * rows from the other one (legacy rows with no game default to CPM2, exactly
 * as the DB column and storefront do).
 */
export function filterAndSortCatalogue<T extends CatalogueRow>(
  products: T[],
  { game, search, categoryId, sort }: CatalogueFilters,
): T[] {
  const q = search.trim().toLowerCase();
  const rows = products.filter((p) => {
    const productGame = p.game ?? "cpm2";
    if (game === "cpm1" && productGame !== "cpm1") return false;
    if (game === "cpm2" && productGame !== "cpm2") return false;
    if (categoryId && String(p.categoryId ?? "") !== categoryId) return false;
    if (q && !`${p.name} #${p.id}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  return [...rows].sort((a, b) => {
    switch (sort) {
      case "oldest":
        return a.id - b.id;
      case "name":
        return byName(a, b);
      case "price_asc":
        return a.basePriceCents - b.basePriceCents;
      case "price_desc":
        return b.basePriceCents - a.basePriceCents;
      case "stock_asc":
        return a.stockQuantity - b.stockQuantity;
      case "stock_desc":
        return b.stockQuantity - a.stockQuantity;
      case "category":
        return (a.categoryId ?? 0) - (b.categoryId ?? 0);
      default:
        return b.id - a.id; // newest
    }
  });
}

type CategoryProduct = {
  id: number;
  categoryId?: number | null;
  game?: ProductGame;
  isPublished?: boolean;
};

/** Only published products in the selected category's own game. */
export function productsForCategory<T extends CategoryProduct>(
  products: T[],
  category: { id: number; game?: ProductGame },
): T[] {
  const game = category.game ?? "cpm2";
  return products.filter(
    (p) =>
      p.isPublished !== false &&
      (p.game ?? "cpm2") === game &&
      p.categoryId === category.id,
  );
}

export type StoreSection = "cars" | "services" | "accounts";

/** The storefront section a product kind lives in. Cars are the default:
 *  anything that is not an account or a service is a car listing. */
export function sectionForKind(kind?: string | null): StoreSection {
  if (kind === "account") return "accounts";
  if (kind === "service") return "services";
  return "cars";
}

type SectionProduct = CategoryProduct & {
  kind?: string | null;
  coverUrl?: string | null;
};

/**
 * Where a category's products actually live, for LINKING: the section
 * holding most of the category's visible products (published + covered).
 * Category links that hardcode /cars route Mods (services) and Accounts
 * into a section whose filter removes them, landing on an empty page.
 * Falls back to cars — the default section — when the category has no
 * visible products yet.
 */
export function sectionForCategory(
  products: SectionProduct[],
  category: { id: number; game?: ProductGame },
): StoreSection {
  const counts: Record<StoreSection, number> = {
    cars: 0,
    services: 0,
    accounts: 0,
  };
  for (const p of productsForCategory(products, category)) {
    if (!p.coverUrl) continue;
    counts[sectionForKind(p.kind)] += 1;
  }
  const best = (Object.entries(counts) as [StoreSection, number][]).sort(
    (a, b) => b[1] - a[1],
  )[0];
  return best && best[1] > 0 ? best[0] : "cars";
}

/**
 * Product image sizes, hardcoded per game (KAMI's catalogue rule): every
 * CPM1 product image is 1080×1080 and every CPM2 product image is 2096×1168.
 * Preview frames take the image's own proportions so the height is set by
 * the image itself — with `object-contain` the picture then fills the frame
 * exactly, never cropped and never floating in empty bands.
 */
export const PRODUCT_IMAGE_SIZE: Record<ProductGame, { width: number; height: number }> = {
  cpm1: { width: 1080, height: 1080 },
  cpm2: { width: 2096, height: 1168 },
};

/** Intrinsic pixel size of a game's product images (for next/image attrs). */
export function productImageSize(game?: string | null): { width: number; height: number } {
  return game === "cpm1" ? PRODUCT_IMAGE_SIZE.cpm1 : PRODUCT_IMAGE_SIZE.cpm2;
}

/** Tailwind frame class giving a product preview its game's image shape. */
export function productImageFrameClass(game?: string | null): string {
  return game === "cpm1" ? "aspect-[1080/1080]" : "aspect-[2096/1168]";
}

export type HubPromo = {
  id: number;
  discountPercent: number;
  backgroundColor: string;
  accentColor: string;
  pillColor: string;
  title: string;
  game: ProductGame;
};

type HubProduct = {
  id: number;
  basePriceCents: number;
  discountPercent: number;
  game?: ProductGame;
};

/**
 * Products with a LIVE product-attached promotion, for the home discovery
 * shelf. This is deliberately promo-driven, not `is_sale`-driven: setting a
 * promotion must make the product appear with its overridden price, colours
 * and Promoted pill without touching the product row.
 */
export function promotedProducts<T extends HubProduct>(
  products: T[],
  promoById: Map<number, HubPromo>,
  limit = 4,
): Array<{ product: T; promo: HubPromo; priceCents: number }> {
  const rows: Array<{ product: T; promo: HubPromo; priceCents: number }> = [];
  for (const product of products) {
    const promo = promoById.get(product.id);
    if (!promo) continue;
    if (promo.game && promo.game !== (product.game ?? "cpm2")) continue;
    rows.push({
      product,
      promo,
      priceCents: effectiveUnitPriceCents(product, promo),
    });
  }
  return rows.slice(0, limit);
}
