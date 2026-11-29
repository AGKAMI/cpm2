"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { vantaApi } from "@/lib/store/client";
import { Button } from "@/components/ui/Button";

/**
 * Store sign-in state for gating purchases (user request: guests can
 * browse, but add-to-cart / buy-now / checkout need an account).
 * "Signed in" = a store customer session OR a Telegram identity —
 * inside the mini app the initData IS the login, so Telegram users
 * are never gated. Returns null while the check is in flight.
 */
export function useStoreAuth(): boolean | null {
  const [authed, setAuthed] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    vantaApi
      .profile()
      .then((data) => {
        if (live) setAuthed(Boolean(data.customer || data.telegramUser));
      })
      .catch(() => {
        if (live) setAuthed(false);
      });
    return () => {
      live = false;
    };
  }, []);
  return authed;
}

/** Full-panel gate shown where a guest hit a members-only action. */
export function SignInGate({ what = "check out" }: { what?: string }) {
  return (
    <section className="panel mx-auto max-w-md rounded-xl border border-border p-8 text-center">
      <h2 className="text-lg font-bold text-foreground">Sign in to {what}</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        Browsing is open to everyone, but buying needs an account — so your
        orders, wallet and deliveries stay attached to you. Inside Telegram
        you are already signed in.
      </p>
      <Link href="/store/profile" className="mt-5 block">
        <Button variant="primary" className="w-full">
          Sign in or create account
        </Button>
      </Link>
      <Link
        href="/store"
        className="mt-3 inline-block text-xs text-muted-foreground underline underline-offset-2"
      >
        Keep browsing
      </Link>
    </section>
  );
}
