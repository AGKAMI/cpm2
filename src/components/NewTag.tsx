/**
 * "NEW" metallic overlay tag for freshly-added products (user request).
 * Sits on the product image's top-left corner; the parent image frame
 * must be positioned (`relative`). Brushed-gold metallic fill via the
 * shared .metallic-gold treatment — no emoji, pure CSS metal.
 */
export function NewTag() {
  return (
    <span className="metallic-gold pointer-events-none absolute left-2 top-2 z-10 rounded-md px-2 py-0.5 text-[10px] font-extrabold tracking-[0.08em] text-[#14100a] shadow-md">
      NEW
    </span>
  );
}
