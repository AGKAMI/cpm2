/**
 * WalletHeader — the store home's top block (restored per user request).
 *
 * Compact by design: ONE row for a signed-in customer (avatar, greeting,
 * platform line, available balance with hide/show, Add funds) instead of an
 * identity card stacked on a wallet card, and ONE slim line for a guest with a
 * sign-in prompt. Honest data only: identity from /api/store/profile (session
 * cookie or verified Telegram initData), the balance from the real wallet. No
 * emojis — the platform mark is the brand SVG and Telegram Stars use StarIcon.
 */

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { vantaApi } from "@/lib/store/client";
import { detectPlatform, type Platform } from "@/lib/platform";
import { StarIcon } from "@/components/StarIcon";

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

  if (!authed) {
    // Guests get one slim prompt — no balance they don't have, no empty cards.
    return (
      <section className="px-1 pt-4">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-secondary px-3 py-2.5">
          <p className="min-w-0 text-xs text-muted-foreground">
            <span className="font-bold text-foreground">Browsing as a guest.</span>{" "}
            Sign in to buy, top up and track orders.
          </p>
          <Link
            href="/store/profile"
            className="shrink-0 rounded-full bg-primary px-3 py-2 text-[11px] font-bold text-primary-foreground transition-[filter] hover:brightness-110"
          >
            Sign in
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="px-1 pt-4">
      <div className="rounded-2xl border border-border bg-secondary px-3 py-3">
        {/* Row 1 — who you are. Full width, so the name never gets squeezed. */}
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/store/profile" className="relative shrink-0" aria-label="Your profile">
            <Avatar key={identity?.photoUrl ?? ""} photoUrl={identity?.photoUrl} name={name} />
            <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-secondary bg-emerald-500" aria-hidden="true" />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-tight text-foreground">
              {greeting()}, {name}
            </p>
            {platform || identity?.username ? (
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                {platform ? (
                  <span className="inline-flex min-w-0 items-center gap-1 font-semibold text-primary">
                    {platform.icon ? (
                      /* The platform's own mark (brand SVGs in /brands) */
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img src={platform.icon} alt="" width={12} height={12} className="h-3 w-3 shrink-0" />
                    ) : null}
                    <span className="truncate">Logged in on {platform.label}</span>
                  </span>
                ) : null}
                {identity?.username ? <span className="truncate">@{identity.username}</span> : null}
              </p>
            ) : null}
          </div>
        </div>

        {/* Row 2 — money. Balance on the left, actions on the right; nothing
            here can push past the card edge on a 360px phone. */}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="flex shrink-0 items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Available balance
              <span title="Telegram Stars are accepted at checkout" className="inline-flex">
                <StarIcon className="h-3 w-3" />
              </span>
            </span>
            <span className="truncate text-base font-bold tabular-nums text-foreground">
              {hidden ? "••••" : walletCents === null ? "—" : (walletCents / 100).toFixed(2)}
              <span className="ml-1 text-[10px] font-bold text-muted-foreground">ZAR</span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setHidden((h) => !h)}
              aria-label={hidden ? "Show balance" : "Hide balance"}
              className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-muted-foreground transition-colors hover:border-primary/60"
            >
              {hidden ? EYE_OFF : EYE}
            </button>
            <Link
              href="/store/wallet"
              className="whitespace-nowrap rounded-full bg-primary px-3 py-2 text-[11px] font-bold text-primary-foreground transition-[filter] hover:brightness-110"
            >
              + Add funds
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/** Profile photo with a letter fallback. The photo URL can 404 or be blocked
 *  in the Telegram WebView, and a broken <img> used to leave an empty circle. */
function Avatar({ photoUrl, name }: { photoUrl?: string; name: string }) {
  const [failed, setFailed] = useState(false);
  if (photoUrl && !failed) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={photoUrl}
        alt=""
        width={40}
        height={40}
        onError={() => setFailed(true)}
        className="h-10 w-10 rounded-full border border-border object-cover"
      />
    );
  }
  return (
    <div className="grid h-10 w-10 place-items-center rounded-full border border-border bg-background text-sm font-bold text-foreground">
      {name.charAt(0).toUpperCase()}
    </div>
  );
}
