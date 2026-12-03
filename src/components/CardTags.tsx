import { orderedCardTags } from "@/lib/store/catalogue";

/**
 * Overlay tags for product cards — ONE row, top-left, in the house
 * hierarchy (see orderedCardTags): NEW first, PROMOTED second, SALE
 * third, FEATURED last, all on a single line next to each other.
 * A sold-out product shows only the SOLD OUT pill: it dominates
 * the card, and the promotion/new/sale tags disappear.
 *
 * The parent positions the row (absolute over the card image, or
 * in-flow where there is no image to overlay). Every tag uses the same
 * pill sizing and brushed-band metal recipe, but has its own hue:
 * NEW is blue, PROMOTED uses the chosen promotion colour, SALE is red,
 * FEATURED is violet, and SOLD OUT is slate.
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
                className="product-tag-pill metallic-pill metallic-pill--soldout soldout"
              >
                Sold out
              </span>
            );
          case "new":
            return (
              <span
                key={kind}
                className="product-tag-pill card-tag-new"
              >
                NEW
              </span>
            );
          case "promoted":
            return (
              <span
                key={kind}
                className="product-tag-pill promo-pill"
                style={{ ["--pill-hue" as string]: pillColor ?? "#d4af4f" }}
              >
                Promoted
              </span>
            );
          case "sale":
            return (
              <span
                key={kind}
                className="product-tag-pill metallic-pill metallic-pill--sale"
              >
                Sale
              </span>
            );
          case "featured":
            return (
              <span
                key={kind}
                className="product-tag-pill metallic-pill metallic-pill--featured"
              >
                Featured
              </span>
            );
        }
      })}
    </div>
  );
}
