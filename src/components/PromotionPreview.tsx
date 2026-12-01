/**
 * VANTA GARAGE — the promotion card, exactly as it renders once posted.
 *
 * One renderer for the saved-promotion miniature AND the create/edit form's
 * live preview, so what the operator sees while composing (above all right
 * after attaching an image) is what posting produces. The form previously
 * previewed only while a transient upload state survived — the moment the
 * image finished attaching, the preview vanished.
 */

export type PromotionPreviewData = {
  title: string;
  subtitle?: string;
  description?: string;
  discountPercent?: number;
  discountCode?: string;
  ctaText?: string;
  backgroundColor?: string;
  accentColor?: string;
  imageUrl?: string;
};

export function PromotionPreview({ promo }: { promo: PromotionPreviewData }) {
  const accent = promo.accentColor || "#d4af4f";
  return (
    <div
      className="promotion-card relative flex-1 overflow-hidden p-5 min-h-[160px]"
      style={{
        // The card is brushed metal in the promotion's Primary colour —
        // the same metal the promoted product cards wear on the store.
        ["--promo-metal" as string]: promo.backgroundColor || "#a8a292",
        color: accent ? "var(--color-paper-sunken)" : undefined,
      }}
    >
      {promo.imageUrl && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={promo.imageUrl}
            alt=""
            className="absolute inset-y-0 right-0 h-full w-[55%] object-cover pointer-events-none"
          />
          <div className="promo-metal-fade absolute inset-0 pointer-events-none" />
        </>
      )}
      <div className="relative z-10">
        <span className="text-[9px] uppercase tracking-[0.2em]" style={{ color: accent }}>
          {promo.subtitle || "Special offer"}
        </span>
        <h4 className="font-serif font-bold text-[18px] leading-none mt-0.5" style={{ color: accent }}>
          {promo.title || "Title"}
        </h4>
        {promo.description && <p className="text-[10px] text-ink mt-1">{promo.description}</p>}
        {((promo.discountPercent ?? 0) > 0 || promo.discountCode) && (
          <p className="text-[10px] mt-1" style={{ color: accent }}>
            {promo.discountCode ? (
              <>
                Code <b className="text-[10px] font-bold tracking-[0.12em]">{promo.discountCode}</b>
                {(promo.discountPercent ?? 0) > 0 ? ` · ${promo.discountPercent}% off` : ""}
              </>
            ) : (
              `${promo.discountPercent}% off`
            )}
          </p>
        )}
        <span
          className="inline-block mt-2 text-[10px] font-bold tracking-wider border rounded-full px-3 py-1"
          style={{ borderColor: accent, color: accent }}
        >
          {promo.ctaText || "Shop now"} ▸
        </span>
      </div>
    </div>
  );
}
