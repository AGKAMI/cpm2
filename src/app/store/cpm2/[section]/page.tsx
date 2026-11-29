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
  return { title: `${key ? key : "CPM 2"} - CPM STORE` };
}

export default async function Cpm2SectionPage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  const { section } = await params;
  const key = resolveSection(section);
  // CPM2 has no services catalogue — anything other than accounts/cars is 404.
  if (!key || key === "services") notFound();
  const { category } = await searchParams;
  const activeCategory = Array.isArray(category) ? category[0] : category;

  const [productRows, categories] = await Promise.all([
    enrichProductsWithCovers(
      await listProducts({ onlyPublished: true }).catch(() => []),
    ).catch(() => []),
    listCategories("cpm2").catch(() => []),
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
      productsForSection(products, "cpm2", key),
      activeCat,
    ).length;
    if (here === 0) {
      const best = (["cars", "services", "accounts"] as const)
        .filter((s) => s !== key)
        .map((s) => ({
          section: s,
          count: productsForCategory(
            productsForSection(products, "cpm2", s),
            activeCat,
          ).length,
        }))
        .sort((a, b) => b.count - a.count)[0];
      if (best && best.count > 0) {
        redirect(
          `/store/cpm2/${best.section}?category=${encodeURIComponent(activeCat.slug)}`,
        );
      }
    }
  }

  return (
    <StoreShell>
      <GameSectionList
        game="cpm2"
        section={key}
        products={products}
        categories={categories}
        activeCategorySlug={activeCategory}
      />
    </StoreShell>
  );
}