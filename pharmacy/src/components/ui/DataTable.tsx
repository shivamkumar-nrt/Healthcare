'use client';

import React, { ReactNode, useState } from 'react';
import {
  ColumnDef,
  PaginationState,
  RowData,
  SortingState,
  Updater,
  flexRender,
  functionalUpdate,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
} from 'lucide-react';
import { count, formatDateTime } from '@/lib/format';
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, clampPage, pageCount, pageRange } from '@/lib/pagination';
import { ariaSort, type TableSort } from '@/lib/tableSort';
import { readStoredSort, storeSort } from '@/lib/usePersistentSort';
import { inputClass } from '@/components/ui/form';
import { Select } from '@/components/ui/Select';

/**
 * The list table every pharmacy screen shares - the EMR's DataTable
 * (frontend/src/components/tenant/dashboard/components/DataTable.tsx) in the
 * pharmacy's colours: sortable headers with an arrow, the Actions column
 * frozen on the right while the rest scrolls sideways (put a `RowActions`
 * menu in it), a loading veil over the rows, and the same footer
 * (row count, rows per page, page n of m, first / previous / next / last).
 *
 * Two ways to feed it:
 * - Server-paged (the norm): pass `total`, `page`, `pageSize` and the change
 *   handlers, and `sort` / `onSort` for the columns the API can sort. The
 *   table shows the page it is given and asks for the next one.
 * - Held in full: leave `total` out and the table pages and sorts the rows
 *   it was handed itself.
 */

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Extra classes for the column's cells. */
    className?: string;
    /** Extra classes for the column's header. */
    headerClassName?: string;
    align?: 'left' | 'right' | 'center';
    /**
     * Let the cell's text wrap. Off by default, as on the EMR: rows stay one
     * height and a wide table scrolls sideways under the frozen Actions column.
     */
    wrap?: boolean;
  }
}

/** The frozen last column's edge, so rows visibly slide under it. */
const FROZEN_EDGE = 'shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.18)]';

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' } as const;
const JUSTIFY = { left: 'justify-start', right: 'justify-end', center: 'justify-center' } as const;

const PAGE_BUTTON =
  'h-8 w-8 inline-flex items-center justify-center rounded-md border border-border bg-card text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-card';
const MOBILE_BUTTON =
  'h-8 px-3 inline-flex items-center gap-1 rounded-md border border-border bg-card text-[13px] font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40';

/** Clicks on these inside a row do their own thing, not open the row. */
const INTERACTIVE =
  'button, a, input, select, textarea, label, [role="menuitem"], [role="menu"], [role="dialog"]';

interface DataTableProps<TData> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  columns: ColumnDef<TData, any>[];
  data: TData[];
  getRowId?: (row: TData) => string;
  onRowClick?: (row: TData) => void;
  rowClassName?: (row: TData) => string;
  /** Shown in place of the rows when there are none (and not loading). */
  emptyState?: ReactNode;
  loading?: boolean;
  loadingText?: string;
  /** Below `md`, each row drawn as this card instead of a table row. */
  mobileCard?: (row: TData) => ReactNode;
  footerContent?: ReactNode;
  /** Pin the last column (Actions) to the right edge. On by default. */
  stickyLastColumn?: boolean;
  noBorder?: boolean;
  /** What the rows are, plural: "1–25 of 312 suppliers". */
  noun?: string;

  // Server paging. Leave `total` out to page the rows in hand instead.
  /** Every row in the list, not just this page. */
  total?: number;
  /** Counted from 1. */
  page?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];

  // Server sorting. A column is sortable when its def says `enableSorting: true`.
  sort?: TableSort<string>;
  onSort?: (column: string) => void;

  // A table that sorts itself (no `onSort`): where it starts, and the key it
  // remembers the operator's sort under in this browser.
  /** e.g. `{ id: 'updatedAt', desc: true }` - newest change first. */
  defaultSort?: { id: string; desc: boolean };
  /** Remember the sort per list, e.g. `'inventory.adjustments'`. */
  persistKey?: string;
}

export function DataTable<TData>({
  columns,
  data,
  getRowId,
  onRowClick,
  rowClassName,
  emptyState,
  loading = false,
  loadingText = 'Loading…',
  mobileCard,
  footerContent,
  stickyLastColumn = true,
  noBorder = false,
  noun = 'rows',
  total,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  sort,
  onSort,
  defaultSort,
  persistKey,
}: DataTableProps<TData>) {
  const isServerPaged = total !== undefined;
  const isServerSorted = onSort !== undefined;

  const [localSorting, setLocalSorting] = useState<SortingState>(() => {
    const stored = persistKey ? readStoredSort(persistKey) : null;
    const known = (id: string) => columns.some((column) => column.id === id);
    if (stored && known(stored.id)) return [stored];
    return defaultSort ? [defaultSort] : [];
  });
  const [localPagination, setLocalPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  });

  const rowCount = isServerPaged ? total : data.length;
  const pagination: PaginationState = isServerPaged
    ? { pageIndex: clampPage(page, rowCount, pageSize) - 1, pageSize }
    : localPagination;

  const handlePaginationChange = (updater: Updater<PaginationState>) => {
    const next = functionalUpdate(updater, pagination);
    if (!isServerPaged) {
      // A new page size starts from the first page, as on server lists.
      setLocalPagination(
        next.pageSize !== pagination.pageSize ? { ...next, pageIndex: 0 } : next,
      );
      return;
    }
    if (next.pageSize !== pagination.pageSize) {
      onPageSizeChange?.(next.pageSize);
      return;
    }
    if (next.pageIndex !== pagination.pageIndex) onPageChange?.(next.pageIndex + 1);
  };

  const sorting: SortingState = isServerSorted
    ? sort
      ? [{ id: sort.column, desc: sort.direction === 'DESC' }]
      : []
    : localSorting;

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: isServerPaged ? undefined : getPaginationRowModel(),
    getSortedRowModel: isServerSorted ? undefined : getSortedRowModel(),
    manualPagination: isServerPaged,
    manualSorting: isServerSorted,
    pageCount: isServerPaged ? pageCount(rowCount, pageSize) : undefined,
    onPaginationChange: handlePaginationChange,
    onSortingChange: (updater) => {
      if (isServerSorted) return;
      const next = functionalUpdate(updater, localSorting);
      setLocalSorting(next);
      if (persistKey) storeSort(persistKey, next[0] ?? null);
    },
    state: { pagination, sorting },
  });

  const rows = table.getRowModel().rows;
  const pages = Math.max(1, table.getPageCount());
  const current = pagination.pageIndex + 1;
  const { from, to } = pageRange(current, pagination.pageSize, rowCount);
  const sizes = pageSizeOptions.includes(pagination.pageSize)
    ? pageSizeOptions
    : [...pageSizeOptions, pagination.pageSize].sort((a, b) => a - b);
  const canChangeSize = !isServerPaged || onPageSizeChange !== undefined;
  const visibleColumns = table.getVisibleLeafColumns().length;

  const empty = loading ? loadingText : emptyState ?? 'No data found';

  return (
    <div
      className={
        noBorder
          ? 'relative overflow-hidden'
          : 'glass-panel relative overflow-hidden rounded-2xl border border-border'
      }
    >
      <div className={`${mobileCard ? 'hidden md:block' : 'block'} overflow-x-auto`}>
        <table className="w-full border-collapse text-left">
          <thead className="bg-muted">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b border-border">
                {headerGroup.headers.map((header, index) => {
                  const meta = header.column.columnDef.meta;
                  const align = meta?.align ?? 'left';
                  const isLast = stickyLastColumn && index === headerGroup.headers.length - 1;
                  const canSort = isServerSorted
                    ? header.column.columnDef.enableSorting === true
                    : header.column.getCanSort();
                  const direction = isServerSorted
                    ? sort?.column === header.column.id
                      ? sort.direction === 'ASC'
                        ? 'asc'
                        : 'desc'
                      : false
                    : header.column.getIsSorted();
                  const label = header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext());
                  const SortIcon =
                    direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown;
                  return (
                    <th
                      key={header.id}
                      colSpan={header.colSpan}
                      aria-sort={
                        !canSort
                          ? undefined
                          : isServerSorted && sort
                            ? ariaSort(sort, header.column.id)
                            : direction === 'asc'
                              ? 'ascending'
                              : direction === 'desc'
                                ? 'descending'
                                : 'none'
                      }
                      className={`whitespace-nowrap px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground ${ALIGN[align]} ${
                        isLast ? `sticky right-0 z-10 border-l border-border bg-muted ${FROZEN_EDGE}` : ''
                      } ${meta?.headerClassName ?? ''}`}
                    >
                      {canSort && !header.isPlaceholder ? (
                        <div className={`flex ${JUSTIFY[align]}`}>
                          <button
                            type="button"
                            onClick={
                              isServerSorted
                                ? () => onSort(header.column.id)
                                : header.column.getToggleSortingHandler()
                            }
                            className={`inline-flex items-center gap-1 uppercase tracking-wider transition-colors hover:text-foreground ${
                              direction ? 'text-foreground' : ''
                            }`}
                          >
                            {label}
                            <SortIcon
                              aria-hidden
                              className={`h-3 w-3 ${direction ? 'text-primary-emphasis' : 'opacity-40'}`}
                            />
                          </button>
                        </div>
                      ) : (
                        label
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="text-sm">
            {rows.length > 0 ? (
              rows.map((row) => (
                <tr
                  key={row.id}
                  className={`group border-b border-border transition-colors last:border-b-0 hover:bg-muted ${
                    onRowClick ? 'cursor-pointer' : ''
                  } ${rowClassName?.(row.original) ?? ''}`}
                  onClick={(event) => {
                    if (!onRowClick) return;
                    if ((event.target as HTMLElement).closest(INTERACTIVE)) return;
                    onRowClick(row.original);
                  }}
                >
                  {row.getVisibleCells().map((cell, index, cells) => {
                    const meta = cell.column.columnDef.meta;
                    const isLast = stickyLastColumn && index === cells.length - 1;
                    return (
                      <td
                        key={cell.id}
                        className={`px-3 py-2.5 ${ALIGN[meta?.align ?? 'left']} ${
                          meta?.wrap ? '' : 'whitespace-nowrap'
                        } ${
                          isLast
                            ? `sticky right-0 z-10 border-l border-border bg-card group-hover:bg-muted ${FROZEN_EDGE}`
                            : ''
                        } ${meta?.className ?? ''}`}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={visibleColumns} className="py-12 text-center text-xs text-muted-foreground">
                  {empty}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {mobileCard && (
        <div className="space-y-3 p-3 md:hidden">
          {rows.length > 0 ? (
            rows.map((row) => <div key={row.id}>{mobileCard(row.original)}</div>)
          ) : (
            <div className="py-12 text-center text-xs text-muted-foreground">{empty}</div>
          )}
        </div>
      )}

      {/* Phone footer: where you are and one step either way. */}
      <div className="border-t border-border px-3 py-3 md:hidden">
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground tabular-nums">
          <span>
            Page {count(current)} of {count(pages)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className={MOBILE_BUTTON}
            >
              <ChevronLeft className="h-4 w-4" /> Prev
            </button>
            <button
              type="button"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className={MOBILE_BUTTON}
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <nav
        aria-label={`${noun} pages`}
        className="hidden border-t border-border px-4 py-3 md:block"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-muted-foreground tabular-nums">
          <span>
            {rowCount > 0 ? (
              <>
                <span className="font-semibold text-foreground">
                  {count(from)}–{count(to)}
                </span>{' '}
                of <span className="font-semibold text-foreground">{count(rowCount)}</span> {noun}
              </>
            ) : (
              `0 ${noun}`
            )}
          </span>

          <div className="flex flex-wrap items-center gap-4">
            {canChangeSize && (
              <label className="flex items-center gap-2 text-[13px] font-normal">
                Rows per page
                <span className="w-[4.5rem]">
                  <Select
                    size="sm"
                    value={pagination.pageSize}
                    onChange={(next) => table.setPageSize(Number(next))}
                    options={sizes.map((size) => ({ value: String(size), label: String(size) }))}
                    searchable={false}
                    minListWidth={72}
                    aria-label="Rows per page"
                  />
                </span>
              </label>
            )}

            <span>
              Page {count(current)} of {count(pages)}
            </span>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
                aria-label="First page"
                title="First page"
                className={PAGE_BUTTON}
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                aria-label="Previous page"
                title="Previous page"
                className={PAGE_BUTTON}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                aria-label="Next page"
                title="Next page"
                className={PAGE_BUTTON}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => table.setPageIndex(pages - 1)}
                disabled={!table.getCanNextPage()}
                aria-label="Last page"
                title="Last page"
                className={PAGE_BUTTON}
              >
                <ChevronsRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </nav>

      {footerContent && <div className="border-t border-border px-4 py-3">{footerContent}</div>}

      {loading && rows.length > 0 && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/60 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-md border border-border bg-card px-3 py-2 text-sm text-foreground shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin text-primary-emphasis" />
            <span>{loadingText}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The "Date modified" column every list carries: when the record last
 * changed. `id` is the column the API sorts it by (`updatedAt` on
 * nestjs-paginate lists); leave `sortable` off where the API cannot sort it.
 */
export function dateModifiedColumn<TData>(
  getValue: (row: TData) => string | Date | null | undefined,
  { id = 'updatedAt', sortable = false }: { id?: string; sortable?: boolean } = {},
): ColumnDef<TData> {
  return {
    id,
    header: 'Date modified',
    // The time itself, so a table that sorts its own rows orders them by it.
    accessorFn: (row) => {
      const value = getValue(row);
      return value ? new Date(value).getTime() || 0 : 0;
    },
    sortDescFirst: true,
    enableSorting: sortable,
    meta: { className: 'text-xs tabular-nums text-muted-foreground' },
    cell: ({ row }) => formatDateTime(getValue(row.original)),
  };
}

/**
 * The bar above a list: search on the left, the list's filters beside it,
 * then Reset (only while something is filtered) and Refresh - as on the
 * EMR's list pages.
 */
export function DataTableToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Search…',
  filters,
  isFiltered = false,
  onReset,
  onRefresh,
  isRefreshing = false,
  actions,
}: {
  search?: string;
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** The list's filter controls; `DataTableFilter` for a dropdown. */
  filters?: ReactNode;
  /** Something other than the defaults is in force: shows Reset. */
  isFiltered?: boolean;
  onReset?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  /** Buttons for the right-hand end: Add, Export... */
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {onSearchChange && (
        <div className="relative w-full sm:w-auto sm:min-w-52 sm:max-w-xs sm:flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search ?? ''}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder.replace(/…$/, '')}
            className={`${inputClass} h-9 pl-8 text-[13px]`}
          />
        </div>
      )}
      {filters}
      {isFiltered && onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset
        </button>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh"
            aria-label="Refresh"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-colors hover:bg-muted"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        )}
        {actions}
      </div>
    </div>
  );
}

/** A dropdown filter for `DataTableToolbar`: the app's searchable `Select`. */
export function DataTableFilter({
  label,
  value,
  onChange,
  options,
  className = 'w-full sm:w-40',
}: {
  /** Read by screen readers; the first option says what "all" means. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string; disabled?: boolean; group?: string }>;
  className?: string;
}) {
  return (
    <span className={`block ${className}`}>
      <Select
        value={value}
        onChange={onChange}
        options={options}
        aria-label={label}
        searchPlaceholder={`Search ${label.toLowerCase()}…`}
      />
    </span>
  );
}
