/**
 * A tile cover composed from its options' images: one image for a leaf
 * option, side-by-side panels for a collage, and a 2×2 grid when a panel
 * is itself a collage (e.g. Accounts inside the CPM1 home tile).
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

function Panel({ panel }: { panel: CoverPanel }) {
  if (typeof panel === "string") {
    return (
      <span className="relative block h-full min-w-0 flex-1 overflow-hidden">
        <PanelImage src={panel} />
      </span>
    );
  }
  return (
    <span className="relative grid h-full min-w-0 flex-1 grid-cols-2 grid-rows-2 gap-[2px] overflow-hidden bg-background">
      {panel.map((src) => (
        <span key={src} className="relative block overflow-hidden">
          <PanelImage src={src} />
        </span>
      ))}
    </span>
  );
}

export function CoverArt({ panels }: { panels: CoverPanel[] }) {
  if (panels.length === 1) {
    return (
      <span className="relative block h-full w-full overflow-hidden">
        <Panel panel={panels[0]} />
      </span>
    );
  }
  return (
    <span className="flex h-full w-full gap-[2px] overflow-hidden bg-background">
      {panels.map((panel, i) => (
        <Panel key={i} panel={panel} />
      ))}
    </span>
  );
}
