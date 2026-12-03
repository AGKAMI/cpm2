/**
 * WalletHeader — the store home's top block, restored per user request
 * (it was removed in an earlier cleanup, leaving empty section markers
 * in StoreHub): an identity card (greeting, avatar, name, and
 * the "Logged in on {platform}" line with the platform's own SVG mark)
 * above a wallet card (Available balance with hide/show eye, Add funds).
 *
 * Honest data only: identity comes from /api/store/profile (session
 * cookie or verified Telegram initData), the balance from the real
 * wallet. No emojis anywhere — the platform mark is the brand SVG and
 * Telegram Stars use the app's StarIcon. Guests get a sign-in card
 * instead of a balance they don't have.
 */

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { vantaApi } from "@/lib/store/client";
import { detectPlatform, type Platform } from "@/lib/platform";

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

const EYE = (
  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" strokeLinejoin="round" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const EYE_OFF = (
  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
    <path d="M4 4l16 16M9.9 5.7A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17.8 17.8 0 0 1-3 3.8M6.6 7.4A17.4 17.4 0 0 0 2.5 12S6 18.5 12 18.5c1.2 0 2.3-.2 3.3-.6" strokeLinejoin="round" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" strokeLinejoin="round" />
  </svg>
);

type Identity = {
  displayName: string;
  username?: string;
  photoUrl?: string;
  authed: boolean;
};

export function WalletHeader() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [walletCents, setWalletCents] = useState<number | null>(null);
  const [hidden, setHidden] = useState(false);
  // "Logged in on X" — read after mount so SSR stays hydration-safe.
  const [platform, setPlatform] = useState<Platform | null>(null);
  // A photo that fails to load falls back to the initial (was a blank circle).
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    setPlatform(detectPlatform());
  }, []);

  useEffect(() => {
    let live = true;
    vantaApi
      .profile()
      .then((data) => {
        if (!live) return;
        setIdentity({
          displayName:
            data.telegramUser?.displayName ||
            data.customer?.inGameName ||
            data.customer?.email ||
            "customer",
          username: data.telegramUser?.username,
          photoUrl: data.telegramUser?.photoUrl,
          authed: Boolean(data.customer || data.telegramUser),
        });
      })
      .catch(() => {
        if (live) setIdentity({ displayName: "customer", authed: false });
      });
    vantaApi
      .wallet()
      .then((data) => {
        if (live) setWalletCents(data.wallet.balanceCents);
      })
      .catch(() => {
        if (live) setWalletCents(null);
      });
    return () => {
      live = false;
    };
  }, []);

  const name = identity?.displayName || "customer";
  const authed = identity?.authed ?? false;

  return (
    <section className="space-y-3 px-1 pt-4">
      {/* Identity card */}
      <div className="flex items-center gap-3 rounded-3xl border border-border bg-secondary p-4">
        <Link href="/store/profile" className="relative shrink-0" aria-label="Your profile">
          {identity?.photoUrl && !photoFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={identity.photoUrl}
              alt=""
              width={48}
              height={48}
              className="h-12 w-12 rounded-full border border-border object-cover"
              onError={() => setPhotoFailed(true)}
            />
          ) : (
            <div className="grid h-12 w-12 place-items-center rounded-full border border-border bg-background text-base font-bold text-foreground">
              {name.charAt(0).toUpperCase()}
            </div>
          )}
          {authed && (
            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-secondary bg-emerald-500" aria-hidden="true" />
          )}
        </Link>
        <div className="min-w-0 flex-1">
          {authed ? (
            <>
              <p className="text-[11px] text-muted-foreground">{greeting()},</p>
              <p className="truncate text-base font-bold leading-tight text-foreground">{name}</p>
              {platform ? (
                <p className="mt-1 inline-flex max-w-full items-center gap-1.5 text-[11px] font-semibold text-primary">
                  {platform.icon ? (
                    /* The platform's own mark (brand SVGs in /brands) */
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={platform.icon} alt="" width={14} height={14} className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <svg className="h-3.5 w-3.5 shrink-0 text-muted-foreground" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M3 12h18M12 3c3 3.5 3 14.5 0 18-3-3.5-3-14.5 0-18Z" />
                    </svg>
                  )}
                  <span className="truncate">Logged in on {platform.label}</span>
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p className="truncate text-base font-bold leading-tight text-foreground">Welcome to CPM Store</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Browsing as a guest —{" "}
                <Link href="/store/profile" className="font-semibold text-primary underline underline-offset-2">
                  sign in
                </Link>{" "}
                to buy, top up and track orders.
              </p>
            </>
          )}
        </div>
      </div>

      {/* Wallet card — only for signed-in customers (a guest has no wallet) */}
      {authed && (
        <div className="rounded-3xl border border-border bg-secondary p-5">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            Available balance
            <button
              type="button"
              onClick={() => setHidden((h) => !h)}
              aria-label={hidden ? "Show balance" : "Hide balance"}
              className="ml-auto grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:border-primary/60"
            >
              {hidden ? EYE_OFF : EYE}
            </button>
          </div>
          <div className="mt-1.5 flex items-end justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-bold tabular-nums text-foreground">
                {hidden ? "••••" : walletCents === null ? "—" : (walletCents / 100).toFixed(2)}
              </span>
              <span className="text-xs font-bold text-muted-foreground">ZAR</span>
            </div>
            <Link
              href="/store/wallet"
              className="shrink-0 whitespace-nowrap rounded-full bg-primary px-5 py-3 text-xs font-bold text-primary-foreground transition-[filter] hover:brightness-110"
            >
              + Add funds
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
