'use client';

import React, { useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Download, Loader2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { GATES, gateAllows, type GateName } from '@/lib/analyticsGates';
import { barPercent, csvFileName, sortRows, toCsv, type SortValue } from '@/lib/analyticsReports';
import { toggleSort, type SortDirection, type TableSort } from '@/lib/tableSort';
import { readStoredSort, storeSort } from '@/lib/usePersistentSort';
import { usePagedRows } from '@/lib/usePagination';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { PermissionNote } from '@/components/PermissionNote';
import { smallButtonClass } from '@/components/ui/form';

/**
 * The pieces every analytics and alerts panel is built from, so ten reports
 * read as one screen: a KPI tile, a titled panel with its own loading, error
 * and permission states, a CSS bar list, and a sortable, paged table that
 * exports what it shows.
 */

// ---------------------------------------------------------------------------
// KPI tiles
// ---------------------------------------------------------------------------

export type Tone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'plain';

const TONE_TEXT: Record<Tone, string> = {
  primary: 'text-primary-emphasis',
  success: 'text-success-emphasis',
  warning: 'text-warning-emphasis',
  danger: 'text-danger-emphasis',
  info: 'text-info-emphasis',
  plain: 'text-foreground',
};

export function KpiTile({
  label,
  value,
  hint,
  tone = 'plain',
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: Tone;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border bg-card">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-lg font-black mt-1 tabular-nums ${TONE_TEXT[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-0.5">{hint}</div>}
    </div>
  );
}

export function KpiGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">{children}</div>;
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

export function Panel({
  title,
  icon: Icon,
  hint,
  actions,
  children,
}: {
  title: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  hint?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-2">
        <div className="min-w-0">
          <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
            {Icon && <Icon className="w-4 h-4 text-primary-emphasis" />}
            {title}
          </h3>
          {hint && <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

/** Whether the signed-in role may use one read, as its route's guard decides. */
export function useGate(gate: GateName): boolean {
  const { hasAccess, hasSlug } = useRBAC();
  return gateAllows(GATES[gate], { hasAccess, hasSlug });
}

/** The line shown in place of a panel the role may not open. */
export function GateNote({ gate }: { gate: GateName }) {
  const { currentUser } = useRBAC();
  const definition = GATES[gate];
  return (
    <PermissionNote>
      {permissionHelp(definition.action, currentUser?.role, definition.grantSlugs)}
    </PermissionNote>
  );
}

/**
 * Loading, failed, or the panel's content. `children` is only called once
 * there is data, so the content never has to null-check it.
 */
export function PanelBody<T>({
  state,
  loadingText = 'Building the report…',
  children,
}: {
  state: { data: T | null; error: string | null; isLoading: boolean };
  loadingText?: string;
  children: (data: T) => React.ReactNode;
}) {
  if (state.error) {
    return (
      <p role="alert" className="py-6 text-center text-danger-emphasis flex items-center justify-center gap-2">
        <AlertTriangle className="w-4 h-4" />
        {state.error}
      </p>
    );
  }
  if (!state.data) {
    return (
      <p className="py-6 text-center text-muted-foreground flex items-center justify-center gap-2">
        {state.isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
        {state.isLoading ? loadingText : 'No data.'}
      </p>
    );
  }
  return (
    <div className={state.isLoading ? 'opacity-60 transition-opacity' : undefined}>{children(state.data)}</div>
  );
}

// ---------------------------------------------------------------------------
// Bars
// ---------------------------------------------------------------------------

/** Horizontal bars in theme colour - the trend view, with no chart library. */
export function BarList({
  rows,
  emptyText = 'Nothing to show.',
  tone = 'primary',
}: {
  rows: ReadonlyArray<{ key: string; label: React.ReactNode; value: number; display: React.ReactNode }>;
  emptyText?: string;
  tone?: 'primary' | 'warning' | 'danger' | 'info';
}) {
  const max = Math.max(0, ...rows.map((row) => row.value));
  const fill = {
    primary: 'bg-primary/70',
    warning: 'bg-warning/70',
    danger: 'bg-danger/70',
    info: 'bg-info/70',
  }[tone];
  if (rows.length === 0) return <p className="py-3 text-center text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="space-y-1.5">
      {rows.map((row) => (
        <li key={row.key} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2">
          <span className="truncate text-foreground">{row.label}</span>
          <span className="h-2.5 rounded-full bg-muted overflow-hidden" aria-hidden="true">
            <span
              className={`block h-full rounded-full ${fill}`}
              style={{ width: `${barPercent(row.value, max)}%` }}
            />
          </span>
          <span className="tabular-nums font-bold text-foreground text-right">{row.display}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface Column<T> {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  /** Makes the header sortable. Also the CSV value unless `csv` is given. */
  sortValue?: (row: T) => SortValue;
  /** The direction a first click sorts in. Numbers default to largest first. */
  firstDirection?: SortDirection;
  render: (row: T) => React.ReactNode;
  csv?: (row: T) => unknown;
  /** Left out of the CSV (an action column, say). */
  noCsv?: boolean;
}

function saveCsv(csv: string, fileName: string): void {
  // A BOM so Excel reads ₹ and Indian names as UTF-8 rather than mojibake.
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function ReportTable<T>({
  rows,
  columns,
  rowKey,
  noun,
  csvName,
  period,
  initialSort,
  persistKey,
  totals,
  emptyText = 'Nothing in this window.',
  pageSize,
  onRefresh,
  isRefreshing = false,
}: {
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T, index: number) => string;
  noun: string;
  /** Omit to hide the export button. */
  csvName?: string;
  period?: { from?: string; to?: string };
  /** Omit to keep the server's order until a header is clicked. */
  initialSort?: TableSort<string>;
  /**
   * Remembers the sort the user picks in this browser under this key
   * (`pharmacy.sort.<key>`), so the report reopens on it. Omit to forget it.
   */
  persistKey?: string;
  /** A totals row, by column key. */
  totals?: Partial<Record<string, React.ReactNode>>;
  emptyText?: string;
  pageSize?: number;
  /** Shows the toolbar's Refresh button: reload the report this table shows. */
  onRefresh?: () => void;
  isRefreshing?: boolean;
}) {
  const [sort, setSort] = useState<TableSort<string> | null>(() => {
    const stored = persistKey ? readStoredSort(persistKey) : null;
    // A stored column the report no longer sorts by is ignored.
    if (stored && columns.some((column) => column.key === stored.id && column.sortValue)) {
      return { column: stored.id, direction: stored.desc ? 'DESC' : 'ASC' };
    }
    return initialSort ?? null;
  });

  const sorted = useMemo(() => {
    const column = sort ? columns.find((entry) => entry.key === sort.column) : undefined;
    if (!sort || !column?.sortValue) return rows;
    return sortRows(rows, column.sortValue, sort.direction);
  }, [rows, columns, sort]);

  const paged = usePagedRows(sorted, `${sort?.column ?? ''}|${sort?.direction ?? ''}|${rows.length}`, pageSize);

  const directions = useMemo(
    () =>
      Object.fromEntries(
        columns.map((column) => [
          column.key,
          column.firstDirection ?? (column.align === 'right' ? 'DESC' : 'ASC'),
        ]),
      ) as Record<string, SortDirection>,
    [columns],
  );

  const onSort = (key: string) => {
    const next = toggleSort(sort ?? { column: '', direction: 'ASC' }, key, directions);
    setSort(next);
    if (persistKey) storeSort(persistKey, { id: next.column, desc: next.direction === 'DESC' });
  };

  // The report's own columns, as the shared table reads them: a column with a
  // `sortValue` sorts (here, over every row - the table shows one page).
  const tableColumns = useMemo<ColumnDef<T>[]>(
    () =>
      columns.map((column) => ({
        id: column.key,
        header: column.label,
        enableSorting: column.sortValue !== undefined,
        meta: {
          align: column.align ?? 'left',
          className: `text-xs text-foreground ${column.align === 'right' ? 'tabular-nums' : ''}`,
        },
        cell: ({ row }) => column.render(row.original),
      })),
    [columns],
  );

  const exportCsv = () => {
    const csvColumns = columns
      .filter((column) => !column.noCsv && (column.csv || column.sortValue))
      .map((column) => ({
        label: column.label,
        value: (row: T) => (column.csv ? column.csv(row) : column.sortValue?.(row)),
      }));
    saveCsv(toCsv(csvColumns, sorted), csvFileName(csvName ?? noun, period?.from, period?.to));
  };

  // The totals row, kept under the table: each total beside its column's name.
  const totalCells = totals
    ? columns.filter((column) => totals[column.key] !== undefined && totals[column.key] !== null)
    : [];
  const showToolbar = Boolean(onRefresh) || Boolean(csvName && rows.length > 0);

  return (
    <div className="space-y-2">
      {showToolbar && (
        <DataTableToolbar
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          actions={
            csvName && rows.length > 0 ? (
              <button type="button" onClick={exportCsv} className={smallButtonClass.secondary}>
                <Download className="w-3.5 h-3.5" /> Export CSV
              </button>
            ) : undefined
          }
        />
      )}
      <DataTable
        columns={tableColumns}
        data={paged.pageRows}
        getRowId={(row) => rowKey(row, sorted.indexOf(row))}
        noun={noun}
        total={paged.total}
        page={paged.page}
        pageSize={paged.pageSize}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        sort={sort ?? undefined}
        onSort={onSort}
        // Reports carry no row actions, so no column is frozen.
        stickyLastColumn={columns[columns.length - 1]?.key === 'actions'}
        emptyState={emptyText}
        footerContent={
          totalCells.length > 0 && rows.length > 0 ? (
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs">
              <span className="font-bold text-foreground">Total</span>
              {totalCells.map((column) => (
                <span key={column.key} className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">{column.label}</span>
                  <span className="font-bold tabular-nums text-foreground">{totals?.[column.key]}</span>
                </span>
              ))}
            </div>
          ) : undefined
        }
      />
    </div>
  );
}
