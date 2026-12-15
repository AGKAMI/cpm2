"use client";

/**
 * FLEET LEDGER — floating vehicle-chat button.
 *
 * KAMI asked for a floating button (not a page-bound one) that opens the
 * Gemini vehicle chat from anywhere in the app. The game prop comes from the
 * current route so the chat's account links land in the game being browsed;
 * every non-fleet route defaults to the main fleet (CPM2).
 *
 * Mounted once in <AppShell> — global, not per-page.
 */

import { useState } from "react";
import { usePathname } from "next/navigation";
import { VehicleChatModal } from "@/components/VehicleChatModal";

export function FleetChatFab() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const game = pathname.startsWith("/fleet/cpm1") ? "cpm1" : "cpm2";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask the fleet which account has a vehicle"
        title="Ask the fleet — which account has that car?"
        className="fixed bottom-20 right-4 z-40 flex h-14 items-center gap-2 rounded-full border border-border bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg transition-transform duration-200 hover:scale-105 active:scale-95 sm:bottom-24 sm:right-6"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path
            d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Ask fleet
      </button>

      <VehicleChatModal open={open} onClose={() => setOpen(false)} game={game} />
    </>
  );
}