import { orderedCardTags } from "@/lib/store/catalogue";

/**
 * Overlay tags for product cards — ONE row, top-left, in the house
 * hierarchy (see orderedCardTags): NEW first, PROMOTED second, SALE
 * third, FEATURED last, all on a single line next to each other.
 * A sold-out product shows only the larger SOLD OUT pill: it dominates
 * the card, and the promotion/new/sale tags disappear.
 *
 * The parent positions the row (absolute over the card image, or
 * in-flow where there is no image to overlay). Each tag keeps the
 * metallic identity it already had: NEW is the brushed-gold tag,
 * PROMOTED the promotion's own pill colour, SALE/FEATURED/SOLD OUT the
 * hue-driven metallic pills.
 */
export function CardTags({
  soldOut = false,
  isNew = false,
  promoted = false,
  pillColor,
  onSale = false,
  featured = false,
  className = "",
}: {
  soldOut?: boolean;
  isNew?: boolean;
  promoted?: boolean;
  /** The promotion's pill colour; only used when promoted. */
  pillColor?: string;
  onSale?: boolean;
  featured?: boolean;
  className?: string;
}) {
  const kinds = orderedCardTags({ soldOut, isNew, promoted, onSale, featured });
  if (kinds.length === 0) return null;
  return (
    <div
      aria-label="Product tags"
      className={`pointer-events-none flex flex-nowrap items-center gap-1 ${className}`}
    >
      {kinds.map((kind) => {
        switch (kind) {
          case "soldout":
            return (
              <span
                key={kind}
                className="metallic-pill soldout"
                style={{ ["--pill-hue" as string]: "#ef4444" }}
              >
                Sold out
              </span>
            );
          case "new":
            return (
              <span
                key={kind}
                className="metallic-gold rounded-md px-2 py-0.5 text-[10px] font-extrabold tracking-[0.08em] text-[#14100a] shadow-md"
              >
                NEW
              </span>
            );
          case "promoted":
            return (
              <span
                key={kind}
                className="promo-pill"
                style={{ ["--pill-hue" as string]: pillColor ?? "#d4af4f" }}
              >
                Promoted
              </span>
            );
          case "sale":
            return (
              <span
                key={kind}
                className="metallic-pill"
                style={{ ["--pill-hue" as string]: "#ef4444" }}
              >
                Sale
              </span>
            );
          case "featured":
            return (
              <span
                key={kind}
                className="metallic-pill"
                style={{ ["--pill-hue" as string]: "#d4af4f" }}
              >
                Featured
              </span>
            );
        }
      })}
    </div>
  );
}
