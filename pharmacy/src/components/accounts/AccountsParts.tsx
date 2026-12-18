'use client';

import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Download, Loader2, Lock, RotateCw } from 'lucide-react';
import { Notice, smallButtonClass, inputClass } from '@/components/ui/form';
import { ariaSort, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { toCsv } from '@/lib/accountsBooks';

/**
 * The pieces every Accounts and GST & Compliance screen is built from, in the
 * look the Expenses, Khata and GST returns screens already have: the header
 * card, the KPI tile, the period bar, the sortable header, the panel with a
 * CSV button, and the three states a list can be in besides full.
 */

export function PageHeader({
  icon: Icon,
  tone = 'primary',
  title,
  subtitle,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'info';
  title: string;
  subtitle: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const tones = {
    primary: 'bg-primary/10 border-primary/30 text-primary-emphasis',
    success: 'bg-success/10 border-success/30 text-success-emphasis',
    warning: 'bg-warning/10 border-warning/30 text-warning-emphasis',
    danger: 'bg-danger/10 border-danger/30 text-danger-emphasis',
    info: 'bg-info/10 border-info/30 text-info',
  } as const;
  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
      <div className="flex items-center gap-3">
        <div className={`p-2.5 border rounded-xl ${tones[tone]}`}>
          <Icon className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-foreground">{title}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 text-xs">{actions}</div>}
    </div>
  );
}

export function StatTile({
  label,
  value,
  tone = 'text-foreground',
  hint,
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
  hint?: React.ReactNode;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border bg-card">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-lg font-black mt-1 tabular-nums ${tone}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );
}

/** From / to, the way Expenses lays them out. */
export function DateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  return (
    <>
      <div className="w-36">
        <input
          type="date"
          value={from}
          max={to || undefined}
          onChange={(event) => onFrom(event.target.value)}
          aria-label="From date"
          className={`${inputClass} tabular-nums`}
        />
      </div>
      <span className="text-muted-foreground">to</span>
      <div className="w-36">
        <input
          type="date"
          value={to}
          min={from || undefined}
          onChange={(event) => onTo(event.target.value)}
          aria-label="To date"
          className={`${inputClass} tabular-nums`}
        />
      </div>
    </>
  );
}

/** The strip under the header: filters left, a summary right. */
export function FilterBar({
  children,
  summary,
  isLoading,
}: {
  children: React.ReactNode;
  summary?: React.ReactNode;
  isLoading?: boolean;
}) {
  return (
    <div className="glass-panel p-3 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-2 text-xs">
      {children}
      {isLoading && <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis" />}
      {summary && <span className="ml-auto tabular-nums text-muted-foreground">{summary}</span>}
    </div>
  );
}

/** Tabs in the GST returns screen's style. */
export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: ReadonlyArray<readonly [T, string]>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="tablist" className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border w-fit text-xs overflow-x-auto">
      {tabs.map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all ${
            value === key ? 'bg-primary text-primary-foreground shadow-lg' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** The whole screen, when the role may not open it. */
export function DeniedCard({ title, help }: { title: string; help?: string }) {
  return (
    <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
      <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
      <h2 className="text-foreground font-bold">{title}</h2>
      {help && <p className="text-xs text-muted-foreground max-w-lg mx-auto">{help}</p>}
    </div>
  );
}

/** A read that failed, said as such and retryable - never shown as an empty list. */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Notice tone="danger">
      <div className="flex flex-wrap items-center gap-2">
        <span>{message}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className={smallButtonClass.secondary}>
            <RotateCw className="h-3.5 w-3.5" /> Retry
          </button>
        )}
      </div>
    </Notice>
  );
}

/** The text of a failed read, for `LoadError`. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Tells Excel the file is UTF-8, so ₹ and Hindi names survive. */
const BOM = String.fromCharCode(0xfeff);

export function downloadCsv(name: string, csv: string): void {
  const blob = new Blob([`${BOM}${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** A titled card holding one table, with an optional CSV export of its rows. */
export function Panel({
  title,
  hint,
  actions,
  csv,
  children,
  flush = false,
}: {
  title: React.ReactNode;
  hint?: React.ReactNode;
  actions?: React.ReactNode;
  csv?: {
    name: string;
    rows: ReadonlyArray<object>;
    columns?: ReadonlyArray<{ key: string; label: string }>;
  };
  children: React.ReactNode;
  /** No inner padding: for a table that runs edge to edge with a footer. */
  flush?: boolean;
}) {
  return (
    <section className="glass-panel rounded-2xl border border-border bg-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h3 className="font-bold text-foreground text-sm">{title}</h3>
          {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {csv && (
            <button
              type="button"
              onClick={() => downloadCsv(csv.name, toCsv(csv.rows, csv.columns))}
              disabled={csv.rows.length === 0}
              className={smallButtonClass.secondary}
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
          )}
        </div>
      </div>
      <div className={flush ? '' : 'p-4'}>{children}</div>
    </section>
  );
}

/** The row a table shows when it has nothing to show. */
export function EmptyRow({
  colSpan,
  isLoading,
  loading = 'Loading…',
  empty,
}: {
  colSpan: number;
  isLoading: boolean;
  loading?: string;
  empty: string;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-14 text-center text-muted-foreground">
        {isLoading ? loading : empty}
      </td>
    </tr>
  );
}

export const theadRowClass =
  'text-[11px] font-bold text-muted-foreground bg-background border-b border-border';

/** Sort state for one table, with the tableSort rules. */
export function useTableSort<C extends string>(initial: TableSort<C>, directions: SortDirections<C>) {
  const [sort, setSort] = useState<TableSort<C>>(initial);
  const onSort = (column: C) => setSort((current) => toggleSort(current, column, directions));
  return { sort, onSort };
}

/** A header cell a click can sort by - the Suppliers screen's header. */
export function SortTh<C extends string>({
  column,
  label,
  sort,
  onSort,
  align = 'left',
}: {
  column: C;
  label: string;
  sort: TableSort<C>;
  onSort: (column: C) => void;
  align?: 'left' | 'right' | 'center';
}) {
  const isActive = sort.column === column;
  const Icon = !isActive ? ChevronsUpDown : sort.direction === 'ASC' ? ArrowUp : ArrowDown;
  const alignment = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <th aria-sort={ariaSort(sort, column)} className={`py-2.5 px-3 ${alignment} whitespace-nowrap`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label.toLowerCase()}`}
        className={`inline-flex items-center gap-1 hover:text-foreground transition-colors ${
          isActive ? 'text-foreground' : ''
        }`}
      >
        {label}
        <Icon aria-hidden className={`w-3 h-3 ${isActive ? 'text-primary-emphasis' : 'opacity-40'}`} />
      </button>
    </th>
  );
}

const STATUS_TONES: Record<string, string> = {
  Draft: 'bg-muted text-foreground border-border',
  Posted: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-danger/20 text-danger-emphasis border-danger/40',
  Verified: 'bg-primary/20 text-primary-emphasis border-primary/40',
  Sent: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Settled: 'bg-success/20 text-success-emphasis border-success/40',
  Unmatched: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Matched: 'bg-success/20 text-success-emphasis border-success/40',
  Ignored: 'bg-muted text-muted-foreground border-border',
  Refunded: 'bg-success/20 text-success-emphasis border-success/40',
  Open: 'bg-warning/20 text-warning-emphasis border-warning/40',
  'Partly recovered': 'bg-info/15 text-info-emphasis border-info/40',
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`px-2 py-0.5 rounded border text-[11px] font-black whitespace-nowrap ${
        STATUS_TONES[status] ?? 'bg-muted text-foreground border-border'
      }`}
    >
      {status}
    </span>
  );
}
