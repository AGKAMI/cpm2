"use client";

import { Modal } from "@/components/ui/Modal";
import { CartPanel } from "@/components/CartPanel";

/** Cart as a modal over the current page (header cart button) — the full
 *  cart panel: items, quantities, identity fields and bulk checkout,
 *  without leaving the page you're shopping on. */
export function CartModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Your cart" width="max-w-2xl">
      <CartPanel variant="modal" onNavigate={onClose} />
    </Modal>
  );
}
