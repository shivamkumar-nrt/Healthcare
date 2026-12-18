"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  AgeingBucket,
  BalanceSide,
} from "@/services/pharmacy-accounting.service";

/**
 * The pieces every screen in the Accounts and Books menus needs.
 *
 * Twelve screens print money, a Dr/Cr side and a date range, and each one
 * getting its own copy is how a balance sheet ends up formatting lakhs
 * differently from the trial balance it was derived from. The visual language
 * is unchanged from the rest of the pharmacy module — the same stat tiles,
 * the same filter row, the same table — because these are new screens in an
 * existing workspace, not a new workspace.
 */

/**
 * Money, in the Indian grouping.
 *
 * Always two decimals, even for round figures. An accountant reading a column
 * scans the decimal point to align magnitudes, and a column where some rows
 * have decimals and some do not cannot be scanned that way.
 */
export const formatINR = (value: number | null | undefined) =>
  value === null || value === undefined
    ? "—"
    : `₹${Number(value).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;

/**
 * A balance, with its side.
 *
 * Zero prints as a dash rather than "₹0.00 Dr". A ledger with no balance has
 * no side, and giving it one implies a position that does not exist.
 */
export function BalanceCell({
  debit,
  credit,
  className = "",
}: {
  debit: number;
  credit: number;
  className?: string;
}) {
  if (!debit && !credit) {
    return (
      <span className={`text-sm text-gray-400 dark:text-zinc-600 ${className}`}>
        —
      </span>
    );
  }

  const side: BalanceSide = debit ? "Dr" : "Cr";
  return (
    <span className={`text-sm text-gray-900 dark:text-white ${className}`}>
      {formatINR(debit || credit)}
      <span className="ml-1 text-xs text-gray-500 dark:text-zinc-400">
        {side}
      </span>
    </span>
  );
}

/** The tile used across the module's dashboards, unchanged. */
export function StatCard({
  label,
  value,
  color,
  hint,
}: {
  label: string;
  value: string | number;
  color?: string;
  hint?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
      {hint ? (
        <div className="mt-1 text-[0.625rem] text-gray-400 dark:text-zinc-500">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

/** The from/to pair every book is filtered by. */
export function DateRangeFilter({
  from,
  to,
  onFromChange,
  onToChange,
  onApply,
}: {
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onApply?: () => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">From</span>
        <Input
          type="date"
          value={from}
          onChange={(event) => onFromChange(event.target.value)}
          className="h-9 w-[150px] text-sm"
        />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400">To</span>
        <Input
          type="date"
          value={to}
          onChange={(event) => onToChange(event.target.value)}
          className="h-9 w-[150px] text-sm"
        />
      </div>
      {onApply ? (
        <Button
          variant="outline"
          size="sm"
          className="h-9 text-xs"
          onClick={onApply}
        >
          Apply
        </Button>
      ) : null}
    </div>
  );
}

/**
 * The in-page tab strip, as `PharmacyReportsPage` already renders it.
 *
 * Used where the specification's menu puts several leaves under one heading —
 * a Sale menu with four entries becomes one screen with four tabs, rather than
 * four tabs in a strip that already refuses to hold more than twelve.
 */
export function ViewTabs<T extends string>({
  views,
  active,
  onChange,
}: {
  views: ReadonlyArray<{ id: T; label: string }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 border-b border-gray-200 dark:border-zinc-800 pb-2">
      {views.map((view) => (
        <button
          key={view.id}
          type="button"
          onClick={() => onChange(view.id)}
          className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
            active === view.id
              ? "bg-gray-900 text-white dark:bg-white dark:text-zinc-900"
              : "text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800"
          }`}
          style={{ fontWeight: active === view.id ? 600 : 500 }}
        >
          {view.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The banner that says whether the books tie.
 *
 * Shown on every statement derived from the ledger, not only the trial
 * balance. A balance sheet that is out by ₹4 is out because a voucher is
 * wrong, and the person looking at the balance sheet is the one who needs to
 * know — telling them only on a screen they were not going to open is how the
 * difference survives a quarter.
 */
export function BalanceBanner({
  isBalanced,
  difference,
  balancedLabel,
  context,
}: {
  isBalanced: boolean;
  difference: number;
  balancedLabel: string;
  context?: string;
}) {
  if (isBalanced) {
    return (
      <div className="px-4 py-3 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30">
        <p className="text-xs text-emerald-700 dark:text-emerald-400">
          {balancedLabel}
        </p>
      </div>
    );
  }

  return (
    <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30">
      <p
        className="text-xs text-red-700 dark:text-red-400"
        style={{ fontWeight: 600 }}
      >
        Out by {formatINR(Math.abs(difference))}.
      </p>
      <p className="mt-1 text-xs text-red-600/90 dark:text-red-400/80">
        {context ??
          "Every posted voucher balances by construction, so a difference here comes from an opening balance that was never squared off. Check Voucher Audit, then the opening balances in Ledger Master."}
      </p>
    </div>
  );
}

/** A short explanation strip, matching the module's existing note blocks. */
export function NoteBlock({ children }: { children: ReactNode }) {
  return (
    <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
      <p className="text-xs text-gray-500 dark:text-zinc-400">{children}</p>
    </div>
  );
}

export const AGEING_BUCKET_LABELS: Record<AgeingBucket, string> = {
  notDue: "Not yet due",
  days1To30: "1–30 days",
  days31To60: "31–60 days",
  days61To90: "61–90 days",
  over90: "Over 90 days",
};

export const AGEING_BUCKET_TONE: Record<AgeingBucket, string> = {
  notDue:
    "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
  days1To30:
    "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  days31To60:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  days61To90:
    "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400",
  over90: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
};

/** Today, and the start of the financial year today falls in. */
export function defaultRange(): { from: string; to: string } {
  const today = new Date();
  const year =
    today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  return {
    from: `${year}-04-01`,
    to: today.toISOString().slice(0, 10),
  };
}

export const todayISO = () => new Date().toISOString().slice(0, 10);

/** Turn an error of unknown shape into something worth showing a user. */
export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;
