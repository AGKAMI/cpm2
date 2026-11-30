"use strict";

import { productImageFrameClass } from "@/lib/store/catalogue";
import { SkeletonBlock, SkeletonLines } from "./SkeletonBlock";

/**
 * Per-route skeletons. Each one is a block-for-block twin of the page that
 * renders it: same outer frame, heading position, grids, cards and row
 * order. Where a route's loading file renders the real PageHeading, the
 * skeleton deliberately starts below it so the title never moves.
 */

function TitleBlockSkeleton({ titleWidth = "min(220px, 60%)" }: { titleWidth?: string }) {
  return (
    <div className="py-6">
      <SkeletonBlock width="92px" height="32px" radius="9999px" className="mb-3" />
      <SkeletonBlock width={titleWidth} height="30px" radius="6px" className="mt-3" />
      <SkeletonBlock width="min(360px, 85%)" height="13px" radius="4px" className="mt-2" />
    </div>
  );
}

/** Game hub (/store/cpm1, /store/cpm2) — mirrors GameHubShell. */
export function GameHubSkeleton({ sections = 2 }: { sections?: 2 | 3 }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24" aria-busy="true">
      <TitleBlockSkeleton />
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: sections }).map((_, i) => (
          <div key={i} className="flex flex-col overflow-hidden rounded-2xl border border-border bg-secondary">
            <SkeletonBlock width="100%" height="auto" radius="0px" className="aspect-[16/7]" shimmer={false} />
            <div className="flex flex-col gap-2 px-4 py-4">
              <SkeletonBlock width="55%" height="15px" radius="4px" />
              <SkeletonBlock width="85%" height="11px" radius="4px" />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-6">
        <SkeletonBlock width="130px" height="11px" radius="4px" className="mb-3" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-3">
              <SkeletonBlock width="28px" height="28px" radius="6px" className="shrink-0" />
              <SkeletonBlock width="65%" height="12px" radius="4px" />
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading game…</span>
    </div>
  );
}

/** Game section listing — mirrors GameSectionList for the route's game. */
export function SectionListSkeleton({ game = "cpm2" }: { game?: "cpm1" | "cpm2" }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-24" aria-busy="true">
      <TitleBlockSkeleton titleWidth="min(180px, 50%)" />
      <div className="mb-4 flex flex-wrap gap-2">
        {[64, 84, 72, 96, 58].map((w, i) => (
          <SkeletonBlock key={i} width={`${w}px`} height="28px" radius="9999px" />
        ))}
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <li key={i} className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-background">
            <SkeletonBlock width="100%" height="auto" radius="0px" className={`${productImageFrameClass(game)} w-full`} shimmer={false} />
            <div className="flex flex-1 flex-col gap-1 p-2.5">
              <SkeletonBlock width="80%" height="13px" radius="4px" />
              <SkeletonBlock width="50%" height="11px" radius="4px" className="mt-auto" />
            </div>
          </li>
        ))}
      </ul>
      <span className="sr-only">Loading listings…</span>
    </div>
  );
}

/** App selection (/) — mirrors AppSelection's centred brand + app cards. */
export function AppSelectionSkeleton() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-background p-6 sm:p-10" aria-busy="true">
      <div className="flex flex-col items-center gap-2">
        <SkeletonBlock width="110px" height="44px" radius="8px" />
        <SkeletonBlock width="150px" height="11px" radius="4px" />
      </div>
      <div className="mx-auto flex w-auto max-w-[640px] flex-col gap-4 sm:flex-row sm:gap-6">
        {[0, 1].map((i) => (
          <div key={i} className="flex h-[254px] w-[190px] flex-col items-center gap-2.5 rounded-[10px] border border-border bg-secondary px-[15px] py-[22px]">
            <SkeletonBlock width="40px" height="40px" radius="18px" className="mb-2" />
            <SkeletonBlock width="70%" height="16px" radius="4px" />
            <SkeletonBlock width="90%" height="10px" radius="4px" />
            <SkeletonLines lines={2} className="w-full" />
            <SkeletonBlock width="90px" height="13px" radius="4px" className="mt-auto" />
          </div>
        ))}
      </div>
      <SkeletonBlock width="230px" height="10px" radius="4px" />
      <span className="sr-only">Loading apps…</span>
    </div>
  );
}

/** Fleet game picker (/fleet) — mirrors FleetIndexPage. */
export function FleetHomeSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="mb-1">
        <SkeletonBlock width="min(180px, 55%)" height="40px" radius="8px" />
        <div className="rule-double mt-4" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="panel rounded-[24px] p-6 sm:p-8">
            <div className="flex items-baseline justify-between gap-3">
              <SkeletonBlock width="45%" height="15px" radius="4px" />
              <SkeletonBlock width="64px" height="10px" radius="4px" />
            </div>
            <SkeletonBlock width="80%" height="10px" radius="4px" className="mt-3" />
            <SkeletonBlock width="110px" height="11px" radius="4px" className="mt-6" />
            <div className="mt-5 flex items-center gap-2">
              <SkeletonBlock width="48px" height="20px" radius="9999px" />
              <SkeletonBlock width="100%" height="1px" radius="0px" />
            </div>
          </div>
        ))}
      </div>
      <SkeletonBlock width="min(560px, 90%)" height="10px" radius="4px" className="px-1" />
      <section className="panel mb-8 rounded-[20px] p-6">
        <div className="mb-4 flex items-baseline justify-between gap-3">
          <div className="space-y-1"><SkeletonBlock width="210px" height="15px" radius="4px" /><SkeletonBlock width="170px" height="10px" radius="4px" /></div>
          <SkeletonBlock width="90px" height="10px" radius="4px" />
        </div>
        <SkeletonBlock width="100%" height="40px" radius="6px" className="mb-4" />
        <div className="divide-y divide-border">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-4 py-2.5">
              <SkeletonBlock width="52px" height="11px" radius="4px" />
              <SkeletonBlock width="45%" height="11px" radius="4px" />
              <SkeletonBlock width="90px" height="11px" radius="4px" className="ml-auto" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading fleet…</span>
    </div>
  );
}

/** One game's register (/fleet/cpm1, /fleet/cpm2) — mirrors GameRegister. */
export function FleetRegisterSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <div className="mb-1">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <SkeletonBlock width="min(240px, 60%)" height="40px" radius="8px" />
          <SkeletonBlock width="170px" height="28px" radius="9999px" />
        </div>
        <div className="rule-double mt-4" />
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <SkeletonBlock width="100%" height="42px" radius="12px" className="min-w-[200px] flex-1" />
        <SkeletonBlock width="150px" height="40px" radius="12px" />
        <SkeletonBlock width="150px" height="36px" radius="8px" />
        <SkeletonBlock width="36px" height="36px" radius="8px" />
      </div>
      <SkeletonBlock width="150px" height="36px" radius="8px" />
      <section className="panel overflow-hidden rounded-[20px]">
        <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border bg-background px-4 py-2.5">
          <SkeletonBlock width="180px" height="14px" radius="4px" />
          <SkeletonBlock width="150px" height="10px" radius="4px" />
        </div>
        <div className="divide-y divide-border">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <SkeletonBlock width="24px" height="11px" radius="4px" />
              <SkeletonBlock width="22%" height="24px" radius="6px" />
              <SkeletonBlock width="14%" height="12px" radius="4px" />
              <SkeletonBlock width="16%" height="12px" radius="4px" className="ml-auto" />
              <SkeletonBlock width="16%" height="12px" radius="4px" />
              <SkeletonBlock width="72px" height="28px" radius="6px" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading register…</span>
    </div>
  );
}

/** Fleet account detail (/accounts/[id]) — mirrors the account page. */
export function AccountDetailSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <div className="mb-1">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <SkeletonBlock width="min(260px, 65%)" height="40px" radius="8px" />
          <SkeletonBlock width="210px" height="28px" radius="9999px" />
        </div>
        <div className="rule-double mt-4" />
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <SkeletonBlock width="92px" height="32px" radius="9999px" />
          <SkeletonBlock width="280px" height="28px" radius="8px" />
          <SkeletonBlock width="300px" height="10px" radius="4px" />
        </div>
        <div className="flex gap-2">
          <SkeletonBlock width="64px" height="32px" radius="8px" />
          <SkeletonBlock width="150px" height="32px" radius="8px" />
          <SkeletonBlock width="84px" height="32px" radius="8px" />
        </div>
      </div>
      <section className="panel rounded-[20px] p-5">
        <SkeletonBlock width="140px" height="15px" radius="4px" className="mb-4" />
        <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} width="100%" height="120px" radius="10px" />)}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="panel min-w-0 rounded-[20px] p-5 lg:col-span-2">
          <SkeletonBlock width="110px" height="15px" radius="4px" className="mb-5" />
          <div className="grid gap-5 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <SkeletonBlock key={i} width="100%" height="72px" radius="10px" />)}
          </div>
          <SkeletonBlock width="150px" height="14px" radius="4px" className="mb-3 mt-6" />
          <SkeletonBlock width="100%" height="18px" radius="9999px" />
        </section>
        <div className="flex flex-col gap-4">
          <section className="panel rounded-[20px] p-5"><SkeletonBlock width="110px" height="13px" radius="4px" className="mb-4" /><SkeletonLines lines={3} /></section>
          <section className="panel rounded-[20px] p-5"><SkeletonBlock width="110px" height="13px" radius="4px" className="mb-4" /><SkeletonLines lines={3} /></section>
        </div>
      </div>
      <section className="panel rounded-[20px] p-5">
        <SkeletonBlock width="130px" height="15px" radius="4px" className="mb-4" />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} width="100%" height="74px" radius="12px" />)}
        </div>
      </section>
      <span className="sr-only">Loading account…</span>
    </div>
  );
}

/** Player auth (/auth) — mirrors the centred sign-in/register card. */
export function AuthSkeleton() {
  return (
    <div className="flex min-h-[calc(100vh-env(safe-area-inset-bottom))] items-center justify-center bg-paper px-4 pb-6" aria-busy="true">
      <div className="w-full max-w-[360px]">
        <div className="mb-8 flex flex-col items-center gap-3">
          <SkeletonBlock width="90px" height="10px" radius="4px" />
          <SkeletonBlock width="150px" height="30px" radius="6px" />
          <SkeletonBlock width="260px" height="12px" radius="4px" />
        </div>
        <div className="panel space-y-5 rounded-[28px] p-8 sm:p-10">
          {[0, 1].map((i) => (
            <div key={i} className="space-y-2">
              <SkeletonBlock width="70px" height="11px" radius="4px" />
              <SkeletonBlock width="100%" height="44px" radius="8px" />
            </div>
          ))}
          <SkeletonBlock width="100%" height="46px" radius="8px" />
        </div>
        <SkeletonBlock width="210px" height="12px" radius="4px" className="mx-auto mt-5" />
        <SkeletonBlock width="150px" height="12px" radius="4px" className="mx-auto mt-6" />
      </div>
      <span className="sr-only">Loading sign in…</span>
    </div>
  );
}

/** Console lock (/login) — mirrors LoginPage's centred password panel. */
export function LoginSkeleton() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background px-4" aria-busy="true">
      <div className="panel w-full max-w-[380px] rounded-[28px] p-8 sm:p-10">
        <SkeletonBlock width="48px" height="48px" radius="full" className="mx-auto" />
        <SkeletonBlock width="130px" height="22px" radius="6px" className="mx-auto mt-4" />
        <SkeletonBlock width="85%" height="12px" radius="4px" className="mx-auto mt-2" />
        <div className="mt-5 space-y-2">
          <SkeletonBlock width="110px" height="11px" radius="4px" />
          <SkeletonBlock width="100%" height="44px" radius="8px" />
        </div>
        <SkeletonBlock width="100%" height="46px" radius="8px" className="mt-6" />
        <SkeletonBlock width="180px" height="12px" radius="4px" className="mx-auto mt-4" />
      </div>
      <span className="sr-only">Loading console lock…</span>
    </div>
  );
}

/** Store admin-login — mirrors AdminLoginForm's verifying plate. */
export function AdminLoginSkeleton() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-6 text-center" aria-busy="true">
      <SkeletonBlock width="48px" height="48px" radius="full" className="mb-4" />
      <SkeletonBlock width="210px" height="18px" radius="5px" />
      <SkeletonBlock width="300px" height="14px" radius="4px" className="mt-2" />
      <span className="sr-only">Verifying admin access…</span>
    </div>
  );
}

/** Long-form legal page — mirrors LegalDocView. */
export function LegalSkeleton() {
  return (
    <div className="mx-auto w-full max-w-2xl p-8" aria-busy="true">
      <SkeletonBlock width="150px" height="32px" radius="9999px" className="mb-8" />
      <SkeletonBlock width="min(360px, 80%)" height="28px" radius="6px" />
      <SkeletonBlock width="90px" height="10px" radius="4px" className="mb-6 mt-2" />
      <SkeletonLines lines={4} />
      {[0, 1, 2].map((i) => (
        <div key={i} className="mt-6">
          <SkeletonBlock width="180px" height="18px" radius="5px" className="mb-2" />
          <SkeletonLines lines={3} />
        </div>
      ))}
      <span className="sr-only">Loading document…</span>
    </div>
  );
}

/** Notifications page — count/action row over the divided list. */
export function NotificationsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-4 flex items-center justify-between">
        <SkeletonBlock width="130px" height="12px" radius="4px" />
        <SkeletonBlock width="126px" height="32px" radius="6px" />
      </div>
      <div className="flex flex-col overflow-hidden rounded-xl border border-border bg-raised">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="border-b border-border px-4 py-3 last:border-b-0">
            <div className="mb-1 flex items-start justify-between gap-3">
              <SkeletonBlock width="45%" height="14px" radius="4px" />
              <SkeletonBlock width="110px" height="10px" radius="4px" />
            </div>
            <SkeletonBlock width="85%" height="12px" radius="4px" />
          </div>
        ))}
      </div>
      <span className="sr-only">Loading notifications…</span>
    </div>
  );
}

function StoreRowsSkeleton({ rows, withMeta = true }: { rows: number; withMeta?: boolean }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <article key={i} className="panel rounded-xl border border-border p-4">
          <div className="mb-2 flex items-baseline justify-between gap-3">
            <SkeletonBlock width="150px" height="12px" radius="4px" />
            <SkeletonBlock width="58px" height="20px" radius="4px" />
          </div>
          {withMeta && (
            <div className="mb-2 flex items-center justify-between gap-3">
              <SkeletonBlock width="55%" height="14px" radius="4px" />
              <SkeletonBlock width="120px" height="12px" radius="4px" />
            </div>
          )}
          <SkeletonBlock width="80%" height="12px" radius="4px" />
        </article>
      ))}
    </div>
  );
}

/** Support — new-ticket form, then My Tickets. */
export function SupportSkeleton() {
  return (
    <div aria-busy="true">
      <section className="mb-8">
        <SkeletonBlock width="140px" height="15px" radius="4px" className="mb-4" />
        <div className="space-y-3">
          <SkeletonBlock width="100%" height="42px" radius="6px" />
          <SkeletonBlock width="100%" height="112px" radius="6px" />
          <SkeletonBlock width="120px" height="40px" radius="8px" />
        </div>
      </section>
      <section>
        <SkeletonBlock width="90px" height="15px" radius="4px" className="mb-4" />
        <StoreRowsSkeleton rows={3} withMeta={false} />
      </section>
      <span className="sr-only">Loading support…</span>
    </div>
  );
}

/** Appointments — Upcoming and Completed card sections. */
export function AppointmentsSkeleton() {
  return (
    <div aria-busy="true">
      {[2, 1].map((rows, section) => (
        <section key={section} className={section === 0 ? "mb-8" : undefined}>
          <SkeletonBlock width="100px" height="15px" radius="4px" className="mb-4" />
          <StoreRowsSkeleton rows={rows} />
        </section>
      ))}
      <span className="sr-only">Loading appointments…</span>
    </div>
  );
}

/** Wallet — centred balance, credit presets/custom top-up, then History. */
export function WalletSkeleton() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 pb-24" aria-busy="true">
      <section className="panel rounded-xl border border-border p-6 text-center">
        <SkeletonBlock width="120px" height="12px" radius="4px" className="mx-auto" />
        <SkeletonBlock width="150px" height="36px" radius="8px" className="mx-auto mt-2" />
        <SkeletonBlock width="250px" height="11px" radius="4px" className="mx-auto mt-2" />
      </section>
      <section className="panel mt-4 rounded-xl border border-border p-6">
        <SkeletonBlock width="100px" height="14px" radius="4px" />
        <SkeletonBlock width="85%" height="11px" radius="4px" className="mt-1" />
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} width="100%" height="40px" radius="8px" />)}
        </div>
        <div className="mt-3 flex items-end gap-2">
          <SkeletonBlock width="100%" height="58px" radius="8px" className="flex-1" />
          <SkeletonBlock width="92px" height="40px" radius="8px" />
        </div>
      </section>
      <section className="panel mt-4 rounded-xl border border-border p-6">
        <SkeletonBlock width="80px" height="14px" radius="4px" className="mb-3" />
        <div className="divide-y divide-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-3">
              <div className="space-y-1.5"><SkeletonBlock width="140px" height="12px" radius="4px" /><SkeletonBlock width="190px" height="10px" radius="4px" /></div>
              <SkeletonBlock width="72px" height="16px" radius="4px" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading wallet…</span>
    </main>
  );
}

/** Owner dashboard — Store Stats, Telegram Stars, Add admin, Admins. */
export function OwnerSkeleton() {
  return (
    <div aria-busy="true">
      {[5, 4].map((count, section) => (
        <section key={section} className="mb-6">
          <SkeletonBlock width="120px" height="12px" radius="4px" className="mb-3" />
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: count }).map((_, i) => (
              <article key={i} className="panel rounded-xl border border-border p-5">
                <SkeletonBlock width="55%" height="10px" radius="4px" />
                <SkeletonBlock width="40%" height="20px" radius="5px" className="mt-1" />
              </article>
            ))}
          </div>
        </section>
      ))}
      <section className="panel mb-8 rounded-xl border border-border p-6">
        <SkeletonBlock width="100px" height="14px" radius="4px" className="mb-4" />
        <SkeletonLines lines={2} className="mb-4" />
        <div className="grid gap-3 sm:grid-cols-3">
          <SkeletonBlock width="100%" height="58px" radius="8px" />
          <SkeletonBlock width="100%" height="58px" radius="8px" />
          <SkeletonBlock width="100%" height="40px" radius="8px" className="self-end" />
        </div>
      </section>
      <section>
        <div className="mb-4 flex items-baseline justify-between">
          <SkeletonBlock width="70px" height="14px" radius="4px" />
          <SkeletonBlock width="24px" height="12px" radius="4px" />
        </div>
        <div className="grid gap-2">
          {[0, 1].map((i) => (
            <article key={i} className="panel flex items-center justify-between gap-2 rounded-xl border border-border p-4">
              <SkeletonBlock width="150px" height="12px" radius="4px" />
              <SkeletonBlock width="150px" height="12px" radius="4px" />
              <SkeletonBlock width="76px" height="32px" radius="6px" />
            </article>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading owner dashboard…</span>
    </div>
  );
}

/** Single order detail — Vehicle and Status panels below the heading. */
export function OrderDetailSkeleton() {
  return (
    <div aria-busy="true">
      <div className="grid gap-6 md:grid-cols-2">
        {[0, 1].map((i) => (
          <section key={i} className="panel rounded-xl border border-border bg-background p-6">
            <SkeletonBlock width="90px" height="14px" radius="4px" className="mb-4" />
            {i === 0 ? (
              <>
                <SkeletonBlock width="65%" height="14px" radius="4px" className="mb-4" />
                <SkeletonBlock width="130px" height="20px" radius="5px" />
              </>
            ) : (
              <div className="space-y-3">
                <SkeletonBlock width="100%" height="34px" radius="8px" className="mb-4" />
                {[0, 1, 2].map((row) => (
                  <div key={row} className="flex items-baseline gap-2">
                    <SkeletonBlock width="70px" height="12px" radius="4px" />
                    <SkeletonBlock width="120px" height="14px" radius="4px" />
                  </div>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
      <section className="panel mt-6 rounded-xl border border-border bg-background p-6">
        <SkeletonBlock width="130px" height="14px" radius="4px" className="mb-3" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SkeletonBlock width="100%" height="38px" radius="8px" className="flex-1" />
          <SkeletonBlock width="120px" height="36px" radius="8px" />
        </div>
      </section>
      <span className="sr-only">Loading order…</span>
    </div>
  );
}

/** Checkout thank-you — mirrors the confirmed-order panel. */
export function ThankYouSkeleton() {
  return (
    <div aria-busy="true">
      <section className="panel rounded-xl border border-border p-10 text-center">
        <SkeletonBlock width="48px" height="48px" radius="full" className="mx-auto mb-4" />
        <SkeletonBlock width="210px" height="28px" radius="6px" className="mx-auto mb-2" />
        <SkeletonLines lines={2} className="mx-auto max-w-md" />
        <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
          <SkeletonBlock width="150px" height="42px" radius="8px" />
          <SkeletonBlock width="150px" height="42px" radius="8px" />
        </div>
      </section>
      <span className="sr-only">Loading confirmation…</span>
    </div>
  );
}

/** Trade Desk — game tabs over the two offer panels and verdict. */
export function TradeSkeleton({ variant = "desk" }: { variant?: "desk" | "guest" }) {
  if (variant === "guest") {
    return (
      <div className="mx-auto flex w-full max-w-[700px] flex-col gap-5 px-4 sm:px-6 lg:px-8" aria-busy="true">
        <div className="mb-6 flex items-center gap-3 border-b border-ink pb-4">
          <SkeletonBlock width="32px" height="32px" radius="full" />
          <SkeletonBlock width="220px" height="14px" radius="4px" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="panel-tight flex flex-col gap-3 rounded-[18px] px-4 py-4">
              <SkeletonBlock width="45%" height="12px" radius="4px" />
              <SkeletonBlock width="100%" height="48px" radius="12px" />
              <SkeletonBlock width="100%" height="48px" radius="12px" />
              <SkeletonBlock width="100%" height="36px" radius="8px" className="border-t border-ink pt-3" />
            </div>
          ))}
        </div>
        <SkeletonBlock width="min(420px, 80%)" height="12px" radius="4px" className="mx-auto" />
        <span className="sr-only">Loading trade calculator…</span>
      </div>
    );
  }
  return (
    <div aria-busy="true">
      <div className="mb-6 flex items-center justify-between gap-3 border-b border-ink pb-4">
        <div>
          <SkeletonBlock width="190px" height="36px" radius="7px" />
          <div className="rule-double mt-4" />
        </div>
        <SkeletonBlock width="190px" height="28px" radius="9999px" />
      </div>
      <div className="mb-4 flex gap-2">
        <SkeletonBlock width="82px" height="36px" radius="9999px" />
        <SkeletonBlock width="82px" height="36px" radius="9999px" />
      </div>
      <div className="mx-auto flex w-full max-w-[700px] flex-col gap-5 px-4 sm:px-6 lg:px-8">
        <div className="mb-6 flex items-center gap-3 border-b border-ink pb-4">
          <SkeletonBlock width="32px" height="32px" radius="full" />
          <SkeletonBlock width="220px" height="14px" radius="4px" />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="panel-tight flex flex-col gap-3 rounded-[18px] px-4 py-4">
              <div className="flex items-baseline justify-between gap-2">
                <SkeletonBlock width="45%" height="12px" radius="4px" />
                <SkeletonBlock width="90px" height="24px" radius="9999px" />
              </div>
              <SkeletonBlock width="100%" height="48px" radius="12px" />
              <SkeletonBlock width="100%" height="48px" radius="12px" />
              <SkeletonBlock width="100%" height="36px" radius="8px" className="border-t border-ink pt-3" />
            </div>
          ))}
        </div>
      <section className="rounded-[18px] border border-border bg-background px-5 py-5 text-center">
        <SkeletonBlock width="90px" height="11px" radius="4px" className="mx-auto" />
        <SkeletonBlock width="180px" height="32px" radius="7px" className="mx-auto mt-1" />
        <SkeletonBlock width="280px" height="12px" radius="4px" className="mx-auto mt-2" />
      </section>
      </div>
      <span className="sr-only">Loading trade desk…</span>
    </div>
  );
}
