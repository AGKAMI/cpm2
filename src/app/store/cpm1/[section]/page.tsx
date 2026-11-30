import { sweepExpiredReservationsThrottled } from "@/lib/store/jobs";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { GameSectionList, productsForSection, resolveSection } from "@/components/GameSectionList";
import { productsForCategory } from "@/lib/store/catalogue";
import { StoreShell } from "@/components/StoreShell";
import {
  enrichProductsWithCovers,
  listCategories,
  listProducts,
} from "@/lib/store/products";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}): Promise<Metadata> {
  const { section } = await params;
  const key = resolveSection(section);
  return { title: `${key ? key : "CPM 1"} - CPM STORE` };
}

export default async function Cpm1SectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ category?: string | string[]; type?: string | string[] }>;
}) {
  const { section } = await params;
  const key = resolveSection(section);
  if (!key) notFound();
  const { category, type } = await searchParams;
  const activeCategory = Array.isArray(category) ? category[0] : category;
  const activeType = Array.isArray(type) ? type[0] : type;

  const [productRows, categories] = await Promise.all([
    enrichProductsWithCovers(
      await listProducts({ onlyPublished: true }).catch(() => []),
    ).catch(() => []),
    listCategories("cpm1").catch(() => []),
  ]);
  const products = productRows;
  // Expire stale reservations on real traffic (throttled to once/60s
  // process-wide, idempotent per order). The queue/cron path never ran it.
  void sweepExpiredReservationsThrottled();

  // Category links around the app point at /cars, but a category's products
  // can all live in another section (Mods are services, Accounts are
  // accounts). If this section holds none of the category's visible
  // products and another section does, send the shopper where the
  // products are instead of showing an empty page.
  const activeCat = activeCategory
    ? categories.find((c) => c.slug === activeCategory)
    : undefined;
  if (activeCat) {
    const here = productsForCategory(
      productsForSection(products, "cpm1", key),
      activeCat,
    ).length;
    if (here === 0) {
      const best = (["cars", "services", "accounts"] as const)
        .filter((s) => s !== key)
        .map((s) => ({
          section: s,
          count: productsForCategory(
            productsForSection(products, "cpm1", s),
            activeCat,
          ).length,
        }))
        .sort((a, b) => b.count - a.count)[0];
      if (best && best.count > 0) {
        redirect(
          `/store/cpm1/${best.section}?category=${encodeURIComponent(activeCat.slug)}`,
        );
      }
    }
  }

  return (
    <StoreShell>
      <GameSectionList
        game="cpm1"
        section={key}
        products={products}
        categories={categories}
        activeCategorySlug={activeCategory}
        activeType={activeType}
      />
    </StoreShell>
  );
}