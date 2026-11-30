"use strict";

import { SkeletonBlock } from "./SkeletonBlock";

export function SettingsSkeleton() {
  const rows = (count: number) => (
    <div className="flex flex-col">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-baseline justify-between gap-4 border-b border-ink py-2 last:border-0">
          <SkeletonBlock width="42%" height="12px" radius="4px" />
          <SkeletonBlock width="38%" height="12px" radius="4px" />
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      {/* PageHeading */}
      <div className="mb-1">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <SkeletonBlock width="min(210px, 60%)" height="40px" radius="8px" />
          <SkeletonBlock width="190px" height="28px" radius="9999px" />
        </div>
        <div className="rule-double mt-4" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel rounded-[24px] p-6 sm:p-8">
          <SkeletonBlock width="110px" height="15px" radius="4px" className="mb-4" />
          {rows(5)}
        </section>

        <section className="panel rounded-[24px] p-6 lg:col-span-2">
          <SkeletonBlock width="110px" height="15px" radius="4px" className="mb-4" />
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <SkeletonBlock width="min(320px, 80%)" height="24px" radius="4px" />
            <SkeletonBlock width="180px" height="36px" radius="9999px" />
          </div>
          {[0, 1].map((group) => (
            <div key={group} className="mb-5 last:mb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <SkeletonBlock width="150px" height="14px" radius="4px" />
                <SkeletonBlock width="130px" height="10px" radius="4px" />
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="rounded-[14px] border border-border p-3">
                    <SkeletonBlock width="100%" height="28px" radius="7px" />
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <SkeletonBlock width="45%" height="12px" radius="4px" />
                      <SkeletonBlock width="52px" height="9px" radius="4px" />
                    </div>
                    <SkeletonBlock width="85%" height="10px" radius="4px" className="mt-1" />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section className="panel rounded-[24px] p-6 sm:p-8">
          <SkeletonBlock width="80px" height="15px" radius="4px" className="mb-4" />
          {rows(2)}
          <div className="mt-6 border-t border-ink pt-6">
            <SkeletonBlock width="100%" height="12px" radius="4px" />
            <SkeletonBlock width="82%" height="12px" radius="4px" className="mt-2" />
            <SkeletonBlock width="110px" height="34px" radius="8px" className="mt-4" />
          </div>
        </section>

        <section className="panel rounded-[24px] p-6 sm:p-8">
          <SkeletonBlock width="90px" height="15px" radius="4px" className="mb-4" />
          {rows(1)}
        </section>
      </div>
      <span className="sr-only">Loading settings…</span>
    </div>
  );
}

/**
 * Profile skeleton — a block-for-block twin of ProfileClient's signed-in
 * account view (same wrappers, same order): PageHeading, identity row,
 * equal-share tab bar, Personal information card, account menu, stats.
 * No padding or width of its own: the shell's <main> frames it, exactly
 * like the page.
 */
export function ProfileSkeleton() {
  return (
    <div aria-busy="true">
      {/* PageHeading — back link, title, rule */}
      <div className="mb-1">
        <div className="flex items-center gap-3">
          <SkeletonBlock width="92px" height="32px" radius="9999px" />
          <SkeletonBlock width="130px" height="40px" radius="6px" />
        </div>
        <div className="rule-double mt-4" />
      </div>

      {/* Identity — avatar left, name + Telegram ID, member chip */}
      <section className="mb-5 mt-4">
        <div className="flex items-center gap-4">
          <div className="relative shrink-0">
            <SkeletonBlock width="80px" height="80px" radius="full" />
            <SkeletonBlock width="76px" height="22px" radius="9999px" className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2 translate-y-1/2" />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <SkeletonBlock width="min(180px, 60%)" height="20px" radius="4px" />
            <SkeletonBlock width="min(130px, 45%)" height="12px" radius="4px" />
          </div>
        </div>
        <SkeletonBlock width="150px" height="22px" radius="9999px" className="mt-3" />
      </section>

      {/* Tab bar — three equal shares */}
      <div className="mb-5">
        <div className="flex gap-1 border-b border-border">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex flex-1 justify-center px-2 py-2">
              <SkeletonBlock width="70%" height="14px" radius="4px" />
            </div>
          ))}
        </div>
      </div>

      {/* Personal information card */}
      <section className="mb-8">
        <div className="panel mb-4 rounded-[20px] p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <SkeletonBlock width="160px" height="14px" radius="4px" />
            <SkeletonBlock width="80px" height="10px" radius="4px" />
          </div>
          <div className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2">
            <SkeletonBlock width="60px" height="12px" radius="4px" />
            <SkeletonBlock width="110px" height="14px" radius="4px" />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <SkeletonBlock width="100%" height="64px" radius="8px" />
            <SkeletonBlock width="100%" height="64px" radius="8px" />
          </div>
          <SkeletonBlock width="55%" height="12px" radius="4px" className="mt-2" />
        </div>

        {/* Account menu — wallet / orders / wishlist / support + legal row */}
        <div className="panel mb-4 rounded-[20px] p-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-3 rounded-2xl px-3 py-3">
              <SkeletonBlock width="40px" height="40px" radius="12px" className="shrink-0" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <SkeletonBlock width="45%" height="14px" radius="4px" />
                <SkeletonBlock width="65%" height="11px" radius="4px" />
              </div>
              <SkeletonBlock width="52px" height="14px" radius="4px" />
            </div>
          ))}
          <div className="mt-1 flex items-center justify-between border-t border-border px-3 pb-2 pt-3">
            <SkeletonBlock width="90px" height="12px" radius="4px" />
            <SkeletonBlock width="110px" height="12px" radius="4px" />
          </div>
        </div>

        {/* Email / Telegram rows that follow the menu */}
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center justify-between rounded-lg border border-border bg-background px-3 py-2">
              <div className="space-y-1.5">
                <SkeletonBlock width="64px" height="11px" radius="4px" />
                <SkeletonBlock width="150px" height="14px" radius="4px" />
              </div>
              <SkeletonBlock width="72px" height="11px" radius="4px" />
            </div>
          ))}
        </div>
      </section>
      <span className="sr-only">Loading profile…</span>
    </div>
  );
}
