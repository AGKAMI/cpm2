"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

/**
 * Loading skeletons for the admin SUB-pages — each mirrors the real layout of
 * its page (same sections, same card shapes) so the loader reads as the page
 * arriving, not as a generic spinner. The main /store/admin has AdminSkeleton;
 * these cover the sections reachable from it.
 */

/** Wallet: adjust form card, balances card with search, ledger card. */
export function AdminWalletSkeleton() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-24" aria-busy="true">
      <div className="mb-6 flex items-center gap-2">
        <SkeletonBlock width="130px" height="38px" radius="4px" />
        <SkeletonBlock width="140px" height="38px" radius="4px" />
      </div>
      <div className="space-y-4">
      {/* Adjust form */}
      <div className="panel rounded-xl border border-border p-6">
        <SkeletonBlock width="180px" height="14px" radius="0.25rem" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-1">
              <SkeletonBlock width="90px" height="10px" radius="0.25rem" />
              <SkeletonBlock height="36px" radius="0.375rem" />
            </div>
          ))}
        </div>
        <SkeletonBlock width="150px" height="34px" radius="0.25rem" className="mt-4" />
      </div>
      {/* Balances + search */}
      <div className="panel rounded-xl border border-border p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SkeletonBlock width="90px" height="14px" radius="0.25rem" />
          <SkeletonBlock width="220px" height="32px" radius="0.375rem" />
        </div>
        <div className="mt-3 space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2">
              <div className="space-y-1">
                <SkeletonBlock width="140px" height="12px" radius="0.25rem" />
                <SkeletonBlock width="100px" height="9px" radius="0.25rem" />
              </div>
              <SkeletonBlock width="70px" height="14px" radius="0.25rem" />
            </div>
          ))}
        </div>
      </div>
      {/* Ledger */}
      <div className="panel rounded-xl border border-border p-6">
        <SkeletonBlock width="150px" height="14px" radius="0.25rem" />
        <div className="mt-3 space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-2">
              <div className="space-y-1">
                <SkeletonBlock width="160px" height="12px" radius="0.25rem" />
                <SkeletonBlock width="120px" height="9px" radius="0.25rem" />
              </div>
              <SkeletonBlock width="60px" height="14px" radius="0.25rem" />
            </div>
          ))}
        </div>
      </div>
      </div>
    </main>
  );
}

/** Promotions — mirrors the page heading and read-only promotion cards. */
export function AdminPromotionsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-4 flex items-baseline justify-between">
        <SkeletonBlock width="110px" height="14px" radius="4px" />
        <SkeletonBlock width="150px" height="40px" radius="8px" />
      </div>
      <div className="space-y-4">
        {[0, 1].map((i) => (
          <article key={i} className="panel rounded-xl border border-border p-4">
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <SkeletonBlock width="45%" height="16px" radius="4px" />
              <SkeletonBlock width="58px" height="20px" radius="4px" />
            </div>
            <SkeletonBlock width="85%" height="12px" radius="4px" className="mb-3" />
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <SkeletonBlock width="90px" height="12px" radius="4px" />
              <SkeletonBlock width="90px" height="12px" radius="4px" />
              <SkeletonBlock width="80px" height="12px" radius="4px" />
              <SkeletonBlock width="86px" height="22px" radius="9999px" />
              <SkeletonBlock width="96px" height="32px" radius="6px" />
            </div>
            <SkeletonBlock width="96px" height="48px" radius="6px" />
          </article>
        ))}
      </div>
      <span className="sr-only">Loading promotions…</span>
    </div>
  );
}

/** Dashboard — stat cards, alerts, quick actions, status cards. */
export function AdminDashboardSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <article key={i} className="panel rounded-xl border border-border p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <SkeletonBlock width="90px" height="12px" radius="4px" />
                <SkeletonBlock width="90px" height="24px" radius="5px" />
                <SkeletonBlock width="110px" height="10px" radius="4px" />
              </div>
              <SkeletonBlock width="28px" height="28px" radius="full" />
            </div>
          </article>
        ))}
      </div>
      <section className="mb-8">
        <div className="mb-4 flex items-baseline justify-between">
          <SkeletonBlock width="120px" height="14px" radius="4px" />
          <SkeletonBlock width="70px" height="12px" radius="4px" />
        </div>
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="panel flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="space-y-1.5"><SkeletonBlock width="180px" height="12px" radius="4px" /><SkeletonBlock width="240px" height="10px" radius="4px" /></div>
              <SkeletonBlock width="58px" height="20px" radius="9999px" />
            </div>
          ))}
        </div>
      </section>
      <section className="mb-8">
        <SkeletonBlock width="110px" height="14px" radius="4px" className="mb-4" />
        <div className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((i) => <SkeletonBlock key={i} width="100%" height="76px" radius="8px" />)}
        </div>
      </section>
      <section className="mb-8 grid gap-4 sm:grid-cols-2">
        {[0, 1, 2].map((i) => (
          <article key={i} className="panel rounded-xl border border-border p-6">
            <SkeletonBlock width="55%" height="12px" radius="4px" />
            <SkeletonBlock width="40%" height="24px" radius="5px" className="mt-1" />
            <SkeletonBlock width="80%" height="10px" radius="4px" className="mt-1" />
          </article>
        ))}
      </section>
      <span className="sr-only">Loading admin dashboard…</span>
    </div>
  );
}

/** Admin support — Open Tickets and Resolved ticket-card sections. */
export function AdminSupportSkeleton() {
  const cards = (rows: number, controls = false) => (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <article key={i} className="panel rounded-xl border border-border p-4">
          <div className="mb-2 flex items-baseline justify-between"><SkeletonBlock width="90px" height="12px" radius="4px" /><SkeletonBlock width="58px" height="20px" radius="4px" /></div>
          <div className="mb-2 flex items-center justify-between gap-3"><SkeletonBlock width="50%" height="14px" radius="4px" /><SkeletonBlock width="100px" height="12px" radius="4px" /></div>
          <SkeletonBlock width="85%" height="12px" radius="4px" />
          {controls && <div className="mt-3 flex gap-2"><SkeletonBlock width="130px" height="32px" radius="6px" /><SkeletonBlock width="82px" height="32px" radius="6px" /></div>}
        </article>
      ))}
    </div>
  );
  return (
    <div aria-busy="true">
      <section className="mb-8"><div className="mb-4 flex items-baseline justify-between"><SkeletonBlock width="110px" height="14px" radius="4px" /><SkeletonBlock width="24px" height="12px" radius="4px" /></div>{cards(2, true)}</section>
      <section><div className="mb-4 flex items-baseline justify-between"><SkeletonBlock width="90px" height="14px" radius="4px" /><SkeletonBlock width="24px" height="12px" radius="4px" /></div>{cards(1)}</section>
      <span className="sr-only">Loading support tickets…</span>
    </div>
  );
}

/** Analytics — four summary cards, period switch, revenue bars, sellers table. */
export function AdminAnalyticsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <article key={i} className="panel rounded-xl border border-border p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <SkeletonBlock width="90px" height="12px" radius="4px" />
                <SkeletonBlock width="100px" height="24px" radius="5px" />
                <SkeletonBlock width="110px" height="10px" radius="4px" />
              </div>
              <SkeletonBlock width="28px" height="28px" radius="full" />
            </div>
          </article>
        ))}
      </div>
      <div className="mb-6 flex items-center gap-2">
        <SkeletonBlock width="48px" height="12px" radius="4px" />
        <SkeletonBlock width="210px" height="36px" radius="8px" />
      </div>
      <section className="mb-8">
        <SkeletonBlock width="130px" height="14px" radius="4px" className="mb-4" />
        <div className="panel flex h-48 items-end gap-1 rounded-xl border border-border p-6">
          {[35, 55, 42, 70, 62, 88, 76].map((h, i) => (
            <SkeletonBlock key={i} width="100%" height={`${h}%`} radius="4px" />
          ))}
        </div>
        <SkeletonBlock width="130px" height="12px" radius="4px" className="mx-auto mt-2" />
      </section>
      <section className="mb-8">
        <div className="mb-4 flex items-baseline justify-between">
          <SkeletonBlock width="110px" height="14px" radius="4px" />
          <SkeletonBlock width="104px" height="32px" radius="6px" />
        </div>
        <div className="panel overflow-hidden rounded-xl border border-border">
          <div className="h-11 bg-secondary" />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between border-b border-border px-4 py-3 last:border-0">
              <SkeletonBlock width="35%" height="14px" radius="4px" />
              <SkeletonBlock width="52px" height="14px" radius="4px" />
              <SkeletonBlock width="84px" height="14px" radius="4px" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading analytics…</span>
    </div>
  );
}

/** Deliveries — Pending and Completed appointment-card sections. */
export function AdminDeliveriesSkeleton() {
  const cards = (rows: number) => (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <article key={i} className="panel rounded-xl border border-border p-4">
          <div className="mb-2 flex items-baseline justify-between"><SkeletonBlock width="130px" height="12px" radius="4px" /><SkeletonBlock width="64px" height="20px" radius="4px" /></div>
          <div className="flex items-center justify-between gap-3"><SkeletonBlock width="55%" height="14px" radius="4px" /><SkeletonBlock width="130px" height="12px" radius="4px" /></div>
        </article>
      ))}
    </div>
  );
  return (
    <div aria-busy="true">
      {[2, 1].map((rows, section) => (
        <section key={section} className={section === 0 ? "mb-8" : undefined}>
          <div className="mb-4 flex items-baseline justify-between"><SkeletonBlock width="150px" height="14px" radius="4px" /><SkeletonBlock width="24px" height="12px" radius="4px" /></div>
          {cards(rows)}
        </section>
      ))}
      <span className="sr-only">Loading deliveries…</span>
    </div>
  );
}

/** Accounts manager — mirrors Admin Accounts: import form, stock states, units. */
export function AdminAccountsSkeleton() {
  return (
    <div aria-busy="true">
      <section className="panel mb-8 rounded-xl border border-border p-8">
        <SkeletonBlock width="150px" height="14px" radius="4px" className="mb-4" />
        <SkeletonBlock width="min(480px, 90%)" height="11px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          <SkeletonBlock width="100%" height="58px" radius="8px" />
          <SkeletonBlock width="100%" height="58px" radius="8px" />
          <SkeletonBlock width="100%" height="180px" radius="8px" />
          <SkeletonBlock width="160px" height="40px" radius="8px" />
        </div>
      </section>
      <section className="panel mb-8 rounded-xl border border-border p-6">
        <SkeletonBlock width="130px" height="14px" radius="4px" className="mb-4" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-lg border border-border p-4">
              <SkeletonBlock width="60%" height="12px" radius="4px" />
              <SkeletonBlock width="45%" height="24px" radius="5px" className="mt-1" />
            </div>
          ))}
        </div>
      </section>
      <section className="panel rounded-xl border border-border p-6">
        <SkeletonBlock width="220px" height="14px" radius="4px" className="mb-4" />
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between rounded-lg border border-border px-3 py-2">
              <SkeletonBlock width="45%" height="14px" radius="4px" />
              <SkeletonBlock width="90px" height="10px" radius="4px" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading account credentials…</span>
    </div>
  );
}
/** EFT review — tab row over proof/order cards, mirroring EftReviewClient. */
export function AdminEftSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-4 flex gap-2 border-b border-border px-4">
        {[150, 100, 70].map((w, i) => <SkeletonBlock key={i} width={`${w}px`} height="34px" radius="6px" className="mb-2" />)}
      </div>
      <div className="grid gap-3 px-4">
        {[0, 1, 2].map((i) => (
          <article key={i} className="rounded-xl border border-border p-4">
            <div className="mb-2 flex items-center justify-between gap-2"><SkeletonBlock width="80px" height="12px" radius="4px" /><SkeletonBlock width="130px" height="20px" radius="4px" /></div>
            <div className="mb-2 flex items-baseline gap-2"><SkeletonBlock width="100px" height="14px" radius="4px" /><SkeletonBlock width="70px" height="12px" radius="4px" /></div>
            <SkeletonBlock width="min(360px, 80%)" height="11px" radius="4px" className="mb-3" />
            <SkeletonBlock width="100%" height="128px" radius="8px" className="mb-3" />
            <div className="flex gap-2"><SkeletonBlock width="96px" height="32px" radius="6px" /><SkeletonBlock width="96px" height="32px" radius="6px" /><SkeletonBlock width="110px" height="32px" radius="6px" /></div>
          </article>
        ))}
      </div>
      <span className="sr-only">Loading EFT review…</span>
    </div>
  );
}
