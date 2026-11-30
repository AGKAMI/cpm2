/**
 * Shared shell for a game hub (/store/cpm2, /store/cpm1).
 *
 * Each game is a doorway: pick a sub-catalogue and you get listings. No
 * product grid renders on the hub itself — only the section tiles.
 */

import Link from "next/link";
import type { VantaCategory, VantaProduct } from "@/lib/store/client";
import { sectionForCategory } from "@/lib/store/catalogue";
import { BackLink } from "@/components/ui/BackLink";
import { CoverArt } from "@/components/CoverArt";
import { SECTION_COVERS, type CoverPanel } from "@/lib/store/covers";

export type GameSection = {
  slug: string;
  label: string;
  hint: string;
};

function Tile({ href, label, hint, panels, children }: {
  href: string;
  label: string;
  hint: string;
  /** Cover for this section: its image, or the collage of its options'. */
  panels: CoverPanel[];
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col overflow-hidden rounded-2xl border border-border bg-secondary transition-colors hover:border-primary/60"
    >
      <span className="relative block aspect-[16/7] w-full overflow-hidden bg-background">
        <CoverArt panels={panels} />
        <span
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/45 to-transparent"
        />
      </span>
      <span className="flex flex-col gap-1 px-4 py-4">
        <span className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-foreground">
          <span className="text-ink-soft">{children}</span>
          {label}
        </span>
        <span className="text-[11px] leading-relaxed text-ink-faint">{hint}</span>
      </span>
    </Link>
  );
}

function IconAccount() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" strokeLinecap="round" />
    </svg>
  );
}

function IconCar() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M5 16h14M3 13l2-5h14l2 5v3h-2a2 2 0 1 1-4 0H9a2 2 0 1 1-4 0H3v-3Z" strokeLinecap="round" />
    </svg>
  );
}

function IconWrench() {
  return (
    <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M14 6a4 4 0 1 0 4 4l-8 8a2.8 2.8 0 0 1-4-4l8-8Z" strokeLinecap="round" />
    </svg>
  );
}

const ICONS: Record<string, () => React.ReactElement> = {
  accounts: IconAccount,
  cars: IconCar,
  services: IconWrench,
};

export function GameHubShell({
  game,
  title,
  blurb,
  sections,
  categories = [],
  products = [],
}: {
  game: "cpm1" | "cpm2";
  title: string;
  blurb: string;
  sections: GameSection[];
  /** Already filtered to this game by the page — never show the other game's tree. */
  categories?: VantaCategory[];
  /** Enriched products, used only to route each category tile to the
   *  section its products live in (Mods are services, not cars). */
  products?: VantaProduct[];
}) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24">
      {/* Page title block — NOT a <header>: the app header lives only in StoreShell. */}
      <div className="py-6">
        <BackLink href="/store" label="Store" className="mb-3" />
        <h1 className="mt-3 text-2xl font-bold text-foreground">{title}</h1>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-faint">{blurb}</p>
      </div>

      <nav aria-label={title} className="grid gap-3 sm:grid-cols-2">
        {sections.map((s) => {
          const Icon = ICONS[s.slug] ?? IconCar;
          return (
            <Tile
              key={s.slug}
              href={`/store/${game}/${s.slug}`}
              label={s.label}
              hint={s.hint}
              panels={SECTION_COVERS[game][s.slug] ?? []}
            >
              <Icon />
            </Tile>
          );
        })}
      </nav>

      {/* Admin-created categories are the game's own shelves. They only
          appear here when their `game` matches, and they link into that
          game's listing with the category preselected. */}
      {categories.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-[10px] font-bold uppercase tracking-[0.16em] text-ink-soft">
            Shop by category
          </h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`/store/${game}/${sectionForCategory(products, cat)}?category=${encodeURIComponent(cat.slug)}`}
                className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-3 text-xs font-bold text-foreground transition-colors hover:border-primary/60"
              >
                {cat.imageUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={cat.imageUrl}
                    alt=""
                    className="h-7 w-7 shrink-0 rounded-md object-cover"
                  />
                ) : null}
                <span className="truncate">{cat.name}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}