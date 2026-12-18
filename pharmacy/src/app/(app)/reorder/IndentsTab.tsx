'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ClipboardList, Eye, Plus } from 'lucide-react';
import {
  PURCHASE_INDENT_STATUSES,
  purchaseIndentApi,
  type PurchaseIndentSummary,
} from '@/lib/api/purchaseIndentApi';
import { INDENT_STATUS_TONES, quoteProgress } from '@/lib/purchaseIndent';
import { count, formatDate } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { buttonClass } from '@/components/ui/form';
import { PageHeader, RowAction, errorText } from '../purchase/orders/purchaseParts';
import { ListError, ToolbarDateRange } from '../purchase/_listParts';

type IndentSortColumn = 'code' | 'createdAt' | 'updatedAt' | 'requiredBy' | 'status';

const SORT_DIRECTIONS: SortDirections<IndentSortColumn> = {
  code: 'DESC',
  createdAt: 'DESC',
  updatedAt: 'DESC',
  requiredBy: 'ASC',
  status: 'ASC',
};

/** Last changed first, like every list; the choice is remembered per browser. */
const DEFAULT_SORT: TableSort<IndentSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...PURCHASE_INDENT_STATUSES.map((value) => ({ value, label: value })),
];

/** A status as a pill, in the indent's own colours. */
export function IndentStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full border text-[11px] font-bold ${
        INDENT_STATUS_TONES[status] ?? 'bg-muted text-muted-foreground border-border'
      }`}
    >
      {status}
    </span>
  );
}

/**
 * Purchase indents: what the pharmacy needs, who has been asked for rates,
 * and how far each has got. Paged, sorted and filtered on the server.
 */
export function IndentsTab({
  refreshKey,
  onNew,
  onOpen,
}: {
  refreshKey: number;
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = usePersistentSort('reorder.indents', DEFAULT_SORT, SORT_DIRECTIONS);
  const [rows, setRows] = useState<PurchaseIndentSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filterKey = [search.trim(), status, dateFrom, dateTo, sortParam(sort)].join('|');
  const { page, pageSize, setPage, setPageSize } = usePageState(filterKey);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await purchaseIndentApi.listIndents({
        page,
        limit: pageSize,
        sortBy: sortParam(sort),
        search: search.trim() || undefined,
        status: status || undefined,
        from: dateFrom || undefined,
        to: dateTo || undefined,
      });
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (caught) {
      setRows([]);
      setTotal(0);
      setError(errorText(caught, 'Purchase indents could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, sort, search, status, dateFrom, dateTo]);

  // refreshKey reloads the list after an indent changes in the dialog.
  useDebouncedLoadEffect(load, [load, refreshKey], 300);

  const sortBy = (column: string) =>
    setSort((current) => toggleSort(current, column as IndentSortColumn, SORT_DIRECTIONS));
  const hasFilters = Boolean(search.trim() || status || dateFrom || dateTo);
  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setDateFrom('');
    setDateTo('');
  };

  // The API's indent summary carries no updatedAt, so there is no Date modified column.
  const columns = useMemo<ColumnDef<PurchaseIndentSummary>[]>(
    () => [
      {
        id: 'code',
        header: 'Indent',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <button
              type="button"
              onClick={() => onOpen(row.id)}
              className="font-semibold text-foreground hover:text-primary-emphasis tabular-nums"
            >
              {row.code}
            </button>
            {row.source === 'Reorder' && (
              <div className="text-[11px] text-muted-foreground">From suggestions</div>
            )}
          </>
        ),
      },
      {
        id: 'createdAt',
        header: 'Raised',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.createdAt),
      },
      {
        id: 'requiredBy',
        header: 'Required by',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.requiredBy),
      },
      {
        id: 'items',
        header: 'Items',
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {count(row.itemCount)}
            {row.orderedCount > 0 && row.orderedCount < row.itemCount && (
              <div className="text-[11px] text-muted-foreground">{count(row.orderedCount)} ordered</div>
            )}
          </>
        ),
      },
      {
        id: 'quotations',
        header: 'Quotations',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => quoteProgress(row),
      },
      {
        id: 'purchaseOrders',
        header: 'Purchase orders',
        meta: { className: 'text-muted-foreground tabular-nums', wrap: true },
        cell: ({ row: { original: row } }) =>
          row.purchaseOrderCodes.length ? row.purchaseOrderCodes.join(', ') : '—',
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => <IndentStatusBadge status={row.status} />,
      },
      dateModifiedColumn<PurchaseIndentSummary>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowAction label={`Open ${row.code}`} icon={Eye} onClick={() => onOpen(row.id)} />
        ),
      },
    ],
    [onOpen],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ClipboardList}
        title="Purchase indents"
        subtitle="What is needed, sent to suppliers for their rates. The chosen quotation becomes the purchase order, and receiving it adds the stock."
        actions={
          <button type="button" onClick={onNew} className={buttonClass.primary}>
            <Plus className="w-4 h-4 stroke-[2.5]" /> New indent
          </button>
        }
      />

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Indent number or notes…"
          filters={
            <>
              <DataTableFilter label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
              <ToolbarDateRange from={dateFrom} to={dateTo} onFrom={setDateFrom} onTo={setDateTo} />
            </>
          }
          isFiltered={hasFilters}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : rows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="indents"
          total={error ? 0 : total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={sortBy}
          emptyState={
            error ? (
              <ListError error={error} onRetry={() => void load()} />
            ) : hasFilters ? (
              'No indent matches these filters.'
            ) : (
              'No purchase indents yet. Start one with New indent, or from the ticked suggestions.'
            )
          }
        />
      </div>
    </div>
  );
}
