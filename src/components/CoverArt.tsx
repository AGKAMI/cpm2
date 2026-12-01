/**
 * A tile cover composed from its options' images. Every collage is
 * flattened to its leaf images and laid out in ONE uniform grid, so
 * every cutout is exactly the same size: a section that has options of
 * its own (Accounts) contributes its images as equal cells alongside
 * the leaf sections' images, instead of a nested mini-grid whose
 * cutouts came out a quarter of the size of its neighbours (and, for a
 * one-image nested panel, left three blank cells).
 *
 *   CPM1 home (6 leaves)  -> 3×2 grid    CPM2 home (2) -> 2×1
 *   CPM1 Accounts (4)     -> 2×2 grid    any single image -> full bleed
 *
 * Panels are plain <img> — public cover assets, object-cover cropped.
 */

import type { CoverPanel } from "@/lib/store/covers";

function PanelImage({ src }: { src: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
    />
  );
}

/** Every leaf image in the collage, in panel order. */
function leavesOf(panels: CoverPanel[]): string[] {
  return panels.flatMap((panel) => (typeof panel === "string" ? [panel] : panel));
}

/** Column count for an even grid of n cells (rows follow from n). */
function columnsFor(n: number): number {
  if (n <= 3) return n;
  if (n === 4) return 2;
  return 3;
}

export function CoverArt({ panels }: { panels: CoverPanel[] }) {
  const leaves = leavesOf(panels);
  if (leaves.length === 0) return null;
  if (leaves.length === 1) {
    return (
      <span className="relative block h-full w-full overflow-hidden">
        <PanelImage src={leaves[0]} />
      </span>
    );
  }
  const cols = columnsFor(leaves.length);
  const rows = Math.ceil(leaves.length / cols);
  return (
    <span
      className="grid h-full w-full gap-[2px] overflow-hidden bg-background"
      style={{
        gridTemplateColumns: `repeat(${cols}, 1fr)`,
        gridTemplateRows: `repeat(${rows}, 1fr)`,
      }}
    >
      {leaves.map((src) => (
        <span key={src} className="relative block overflow-hidden">
          <PanelImage src={src} />
        </span>
      ))}
    </span>
  );
}
