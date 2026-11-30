"use client";

import { StoreShell } from "@/components/StoreShell";
import { CartPanel } from "@/components/CartPanel";

/** Cart page — the cart panel inside the store shell. The header cart
 *  button opens the same panel as a modal (CartModal); this route stays
 *  for deep links. */
export function CartClient() {
  return (
    <StoreShell>
      <CartPanel />
    </StoreShell>
  );
}
