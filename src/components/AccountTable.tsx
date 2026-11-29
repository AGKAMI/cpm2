"use client";

import Link from "next/link";
import type { AccountSummary, TrophySummary } from "@/lib/types";
import { GARAGE_RULES, formatNumber } from "@/lib/constants";
import { relativeTime } from "@/lib/format";
import { CapacityGauge } from "@/components/CapacityGauge";
import { PasswordCell } from "@/components/PasswordCell";

export type SortKey = "email" | "cash" | "coins" | "cars" | "updated";

type AccountTableProps = {
  accounts: AccountSummary[];
  busyId: number | null;
  sortKey: SortKey;
  sortDir: "asc" | "desc";
  onSort: (key: SortKey) => void;
  onEdit: (account: AccountSummary) => void;
  onBuySlot: (account: AccountSummary) => void;
  onDelete: (account: AccountSummary) => void;
  onArchive?: (account: AccountSummary) => void;
  onRestore?: (account: AccountSummary) => void;
  onAdjust: (account: AccountSummary, field: "cash" | "coins" | "cars", delta: number) => void;
  mode?: "active" | "archived";
  selectable?: boolean;
  selectedIds?: number[];
  onToggleSelect?: (id: number) => void;
  onToggleAll?: () => void;
  trophies?: Record<number, TrophySummary>;
};

const STEPS = { cash: 1_000_000, coins: 1_000, cars: 1 } as const;

export function AccountTable({
  accounts,
  busyId,
  sortKey,
  sortDir,
  onSort,
  onEdit,
  onBuySlot,
  onDelete,
    onArchive,
    onRestore,
  onAdjust,
  mode = "active",
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  onToggleAll,
  trophies = {},
}: AccountTableProps) {
  const archived = mode === "archived";
  const allSelected = selectable && accounts.length > 0 && accounts.every((a) => selectedIds.includes(a.id));

  return (
    <>
      {/* Desktop: dense fleet table */}
      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full min-w-[980px] border-collapse">
          <thead>
            <tr className="rule-double">
              {selectable ? (
                <th className="w-9 px-2.5 py-3 text-left">
                  <label className="inline-flex h-6 w-6 cursor-pointer items-center justify-center">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() => onToggleAll?.()}
                      aria-label="Select every account"
                      className="h-3.5 w-3.5 accent-racing"
                    />
                  </label>
                </th>
              ) : null}
              <th className="label-caps w-12 px-2.5 py-3 text-left">#</th>
              <th className="label-caps px-2.5 py-3 text-left">
                <SortButton label="Account" active={sortKey === "email"} dir={sortDir} onClick={() => onSort("email")} />
              </th>
              <th className="label-caps px-2.5 py-3 text-left">Password</th>
              <th className="label-caps px-2.5 py-3 text-right">
                <SortButton label="Cash" active={sortKey === "cash"} dir={sortDir} onClick={() => onSort("cash")} align="right" />
              </th>
              <th className="label-caps px-2.5 py-3 text-right">
                <SortButton label="Coins" active={sortKey === "coins"} dir={sortDir} onClick={() => onSort("coins")} align="right" />
              </th>
              <th className="label-caps w-[190px] px-2.5 py-3 text-left">
                <SortButton label="Cars / Capacity" active={sortKey === "cars"} dir={sortDir} onClick={() => onSort("cars")} />
              </th>
              <th className="label-caps w-[96px] px-2.5 py-3 text-left">Trophies</th>
              <th className="label-caps px-2.5 py-3 text-left">Updated</th>
              <th className="label-caps px-2.5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((account, index) => (
              <tr
                key={account.id}
                className={`group border-b border-border ${selectedIds.includes(account.id) ? "fleet-row-selected" : ""} ${busyId === account.id ? "bg-background" : ""}`}
              >
                {selectable ? (
                  <td className="px-2.5 py-3">
                    <label className="inline-flex h-6 w-6 cursor-pointer items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(account.id)}
                        onChange={() => onToggleSelect?.(account.id)}
                        aria-label={`Select ${account.email}`}
                        className="h-3.5 w-3.5 accent-racing"
                      />
                    </label>
                  </td>
                ) : null}
                <td className="num px-2.5 py-3 text-[11px] text-ink-faint">
                  {String(index + 1).padStart(2, "0")}
                </td>
                <td className="px-2.5 py-3">
                  <Link href={`/accounts/${account.id}`} className="inline-block max-w-[210px] hover:border-primary hover:text-primary-foreground">
                    <span className="plate max-w-[210px]">
                      <span className="plate-text num text-[12px]">{account.email}</span>
                    </span>
                  </Link>
                  {account.notes ? (
                    <p className="mt-0.5 max-w-[240px] truncate text-[11px] text-ink-faint">{account.notes}</p>
                  ) : null}
                </td>
                <td className="px-2.5 py-3">
                  <PasswordCell accountId={account.id} />
                </td>
                <td className="px-2.5 py-3">
                  <Stepper
                    value={account.cash}
                    tone="text-ink"
                    step={STEPS.cash}
                    disabled={busyId === account.id || archived}
                    onMinus={() => onAdjust(account, "cash", -STEPS.cash)}
                    onPlus={() => onAdjust(account, "cash", STEPS.cash)}
                  />
                </td>
                <td className="px-2.5 py-3">
                  <Stepper
                    value={account.coins}
                    tone="text-racing"
                    step={STEPS.coins}
                    disabled={busyId === account.id || archived}
                    onMinus={() => onAdjust(account, "coins", -STEPS.coins)}
                    onPlus={() => onAdjust(account, "coins", STEPS.coins)}
                  />
                </td>
                <td className="px-2.5 py-3">
                  <CapacityGauge
                    cars={account.cars}
                    capacity={account.capacity}
                    baseSlots={account.baseSlots}
                    game={account.game}
                  />
                  {archived || !GARAGE_RULES[account.game].hasSlots ? null : (
                    <button
                      type="button"
                      onClick={() => onBuySlot(account)}
                      className="mt-1.5 inline-flex min-h-[24px] cursor-pointer items-center rounded-full font-sans text-[11px] font-medium text-primary-foreground border border-border bg-racing px-3 py-1 transition hover:bg-racing hover:text-primary-foreground hover:text-primary-foreground hover:border-primary"
                    >
                      + unlock 21st slot (100c)
                    </button>
                  )}
                </td>
                <td className="px-2.5 py-3">
                  <TrophyTally summary={trophies[account.id]} />
                </td>
                <td className="px-2.5 py-3 text-[11px] text-ink-faint">{relativeTime(account.updatedAt)}</td>
                <td className="px-2.5 py-3">
                  <div className="flex items-center justify-end gap-2.5">
                    {archived ? (
                      <IconAction
                        label="Restore account"
                        onClick={() => onRestore?.(account)}
                        icon={
                          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                            <path d="M4 12a8 8 0 101.6-5.6" strokeLinecap="round" />
                            <path d="M4 4.5V11h6.2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        }
                      />
                    ) : (
                      <>
                        <IconAction
                          label="Edit account"
                          onClick={() => onEdit(account)}
                          icon={
                            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                              <path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17v3z" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          }
                        />
                        <IconAction
                          label="Delete account permanently"
                          danger
                          onClick={() => onDelete(account)}
                          icon={
                            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true"><path d="M4 2H1V4H15V2H12V0H4V2Z" fill="currentColor"/>
<path fillRule="evenodd" clipRule="evenodd" d="M3 6H13V16H3V6ZM7 9H9V13H7V9Z" fill="currentColor"/></svg>
                          }
                        />
                        {onArchive && (
                          <IconAction
                            label="Archive account"
                            onClick={() => onArchive(account)}
                            icon={
                              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M11.5 21H12.5C16.2712 21 18.1569 21 19.3284 19.8284C20.5 18.6569 20.5 16.7713 20.5 13V6.99805C20.3548 7.00008 20.1509 7.00005 20 7.00002H4C3.84905 7.00005 3.6452 7.00008 3.5 6.99805V13C3.5 16.7713 3.5 18.6569 4.67157 19.8284C5.84315 21 7.72876 21 11.5 21ZM9.07612 11.1173C9 11.3011 9 11.5341 9 12C9 12.4659 9 12.6989 9.07612 12.8827C9.17761 13.1277 9.37229 13.3224 9.61732 13.4239C9.80109 13.5 10.0341 13.5 10.5 13.5H13.5C13.9659 13.5 14.1989 13.5 14.3827 13.4239C14.6277 13.3224 14.8224 13.1277 14.9239 12.8827C15 12.6989 15 12.4659 15 12C15 11.5341 15 11.3011 14.9239 11.1173C14.8224 10.8723 14.6277 10.6776 14.3827 10.5761C14.1989 10.5 13.9659 10.5 13.5 10.5H10.5C10.0341 10.5 9.80109 10.5 9.61732 10.5761C9.37229 10.6776 9.17761 10.8723 9.07612 11.1173Z" fill="currentColor"/>
<g>
<path d="M2 5C2 4.05719 2 3.58579 2.29289 3.29289C2.58579 3 3.05719 3 4 3H20C20.9428 3 21.4142 3 21.7071 3.29289C22 3.58579 22 4.05719 22 5C22 5.94281 22 6.41421 21.7071 6.70711C21.4142 7 20.9428 7 20 7H4C3.05719 7 2.58579 7 2.29289 6.70711C2 6.41421 2 5.94281 2 5Z" fill="currentColor"/>
</g></svg>
                            }
                          />
                        )}
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile / tablet: stacked cards */}
      <div className="flex flex-col gap-3 lg:hidden pb-[max(1rem,env(safe-area-inset-bottom))]">
        {accounts.map((account) => (
          <article
            key={account.id}
            className={`panel-tight rounded-[20px] p-4 border border-border group ${selectedIds.includes(account.id) ? "fleet-row-selected" : ""} ${busyId === account.id ? "bg-background" : ""}`}
          >
            {selectedIds.includes(account.id) && (
              <div className="fleet-gold-shine" aria-hidden="true" />
            )}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/accounts/${account.id}`} className="inline-block hover:border-primary hover:text-primary-foreground">
                  <span className="plate">
                    <span className="plate-text num text-[12px]">{account.email}</span>
                  </span>
                </Link>
                {account.notes ? (
                  <p className="mt-0.5 truncate text-[12px] text-ink-faint">{account.notes}</p>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-2.5">
                {archived ? (
                  <IconAction
                    label="Restore account"
                    onClick={() => onRestore?.(account)}
                    icon={
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                        <path d="M4 12a8 8 0 101.6-5.6" strokeLinecap="round" />
                        <path d="M4 4.5V11h6.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    }
                  />
                ) : (
                  <>
                    <IconAction
                      label="Edit account"
                      onClick={() => onEdit(account)}
                      icon={
                        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                          <path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17v3z" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      }
                    />
                    <IconAction
                      label="Delete account permanently"
                      danger
                      onClick={() => onDelete(account)}
                      icon={
                        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true"><path d="M4 2H1V4H15V2H12V0H4V2Z" fill="currentColor"/>
<path fillRule="evenodd" clipRule="evenodd" d="M3 6H13V16H3V6ZM7 9H9V13H7V9Z" fill="currentColor"/></svg>
                      }
                    />
                    {onArchive && (
                      <IconAction
                        label="Archive account"
                        onClick={() => onArchive(account)}
                        icon={
                          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M11.5 21H12.5C16.2712 21 18.1569 21 19.3284 19.8284C20.5 18.6569 20.5 16.7713 20.5 13V6.99805C20.3548 7.00008 20.1509 7.00005 20 7.00002H4C3.84905 7.00005 3.6452 7.00008 3.5 6.99805V13C3.5 16.7713 3.5 18.6569 4.67157 19.8284C5.84315 21 7.72876 21 11.5 21ZM9.07612 11.1173C9 11.3011 9 11.5341 9 12C9 12.4659 9 12.6989 9.07612 12.8827C9.17761 13.1277 9.37229 13.3224 9.61732 13.4239C9.80109 13.5 10.0341 13.5 10.5 13.5H13.5C13.9659 13.5 14.1989 13.5 14.3827 13.4239C14.6277 13.3224 14.8224 13.1277 14.9239 12.8827C15 12.6989 15 12.4659 15 12C15 11.5341 15 11.3011 14.9239 11.1173C14.8224 10.8723 14.6277 10.6776 14.3827 10.5761C14.1989 10.5 13.9659 10.5 13.5 10.5H10.5C10.0341 10.5 9.80109 10.5 9.61732 10.5761C9.37229 10.6776 9.17761 10.8723 9.07612 11.1173Z" fill="currentColor"/>
<g>
<path d="M2 5C2 4.05719 2 3.58579 2.29289 3.29289C2.58579 3 3.05719 3 4 3H20C20.9428 3 21.4142 3 21.7071 3.29289C22 3.58579 22 4.05719 22 5C22 5.94281 22 6.41421 21.7071 6.70711C21.4142 7 20.9428 7 20 7H4C3.05719 7 2.58579 7 2.29289 6.70711C2 6.41421 2 5.94281 2 5Z" fill="currentColor"/>
</g></svg>
                        }
                      />
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="mt-3">
              <PasswordCell accountId={account.id} />
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-2">
              <div>
                <dt className="label-caps">Cash</dt>
                <dd className="num mt-1 text-[13px] text-ink">{formatNumber(account.cash)}</dd>
              </div>
              <div>
                <dt className="label-caps">Coins</dt>
                <dd className="num mt-1 text-[13px] text-ink">{formatNumber(account.coins)}</dd>
              </div>
              <div>
                <dt className="label-caps">Trophies</dt>
                <dd className="mt-1 text-[12px]">
                  <TrophyTally summary={trophies[account.id]} />
                </dd>
              </div>
              <div>
                <dt className="label-caps">Updated</dt>
                <dd className="mt-1 text-[12px] text-ink-faint">{relativeTime(account.updatedAt)}</dd>
              </div>
            </dl>

            <div className="mt-3">
              <CapacityGauge
                cars={account.cars}
                capacity={account.capacity}
                baseSlots={account.baseSlots}
                game={account.game}
              />
            </div>

            {archived || !GARAGE_RULES[account.game].hasSlots ? null : (
              <button
                type="button"
                onClick={() => onBuySlot(account)}
                className="mt-3 w-full min-h-[44px] cursor-pointer rounded-full border border-border py-2 font-sans text-[11px] font-semibold text-racing hover:border-primary hover:text-primary-foreground"
              >
                + Unlock the 21st slot · 100 coins
              </button>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

function SortButton({
  label,
  active,
  dir,
  onClick,
  align = "left",
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
  align?: "left" | "right";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-[24px] cursor-pointer items-center gap-1 rounded-full ${align === "right" ? "flex-row-reverse" : ""} ${active ? "text-primary-foreground border-racing bg-racing px-2 py-0.5" : "text-ink-soft border-border px-2 py-0.5"}`}
    >
      {label}
      <span
        className={`text-[9px] ${active ? "text-racing" : "text-ink-faint"}`}
        aria-hidden
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          {dir === "asc" ? (
            <path d="M8 14l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M8 10l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
      </span>
    </button>
  );
}

function Stepper({
  value,
  tone,
  step,
  disabled,
  onMinus,
  onPlus,
}: {
  value: number;
  tone: string;
  step: number;
  disabled: boolean;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <div className="flex items-center justify-end gap-1.5">
      <StepButton label={`-${step}`} onClick={onMinus} disabled={disabled}>
        −
      </StepButton>
      <span className={`num min-w-[62px] text-right text-[13px] font-medium ${tone}`}>
        {formatNumber(value)}
      </span>
      <StepButton label={`+${step}`} onClick={onPlus} disabled={disabled}>
        +
      </StepButton>
    </div>
  );
}

function StepButton({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="grid h-10 w-10 cursor-pointer place-items-center rounded-full border border-border text-[13px] leading-none text-ink-soft hover:border-primary hover:text-primary-foreground active:scale-95 disabled:bg-background"
    >
      {children}
    </button>
  );
}

function IconAction({
  label,
  onClick,
  icon,
  danger = false,
  active = false,
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
  danger?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-11 w-11 cursor-pointer place-items-center rounded-full border border-border transition-colors ${
        active
          ? "text-racing border-racing hover:border-primary hover:text-primary-foreground"
          : "text-ink-faint border-border hover:border-primary hover:text-primary-foreground"
      }`}
    >
      {icon}
    </button>
  );
}

/** Compact G/S/B tally for the fleet table. */
function TrophyTally({ summary }: { summary?: TrophySummary }) {
  if (!summary || summary.total === 0) {
    return <span className="num text-[11px] text-ink-faint">-</span>;
  }
  return (
    <span className="num flex items-center gap-2 text-[11px]">
      {summary.gold > 0 ? <span className="text-racing">{summary.gold}G</span> : null}
      {summary.silver > 0 ? <span className="text-ink-soft">{summary.silver}S</span> : null}
      {summary.bronze > 0 ? <span className="text-ink-faint">{summary.bronze}B</span> : null}
    </span>
  );
}
