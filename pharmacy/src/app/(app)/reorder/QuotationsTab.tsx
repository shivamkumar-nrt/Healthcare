'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, FileText } from 'lucide-react';
import {
  QUOTATION_STATUSES,
  purchaseIndentApi,
  type PurchaseQuotation,
} from '@/lib/api/purchaseIndentApi';
import { count, formatDate, money } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import {
  PageHeader,
  RowAction,
  errorText,
  useSupplierOptions,
} from '../purchase/orders/purchaseParts';
import { ListError, supplierFilterOptions } from '../purchase/_listParts';
import { IndentStatusBadge } from './IndentsTab';

type QuotationSortColumn = 'code' | 'createdAt' | 'updatedAt' | 'receivedAt' | 'validUntil' | 'status';

const SORT_DIRECTIONS: SortDirections<QuotationSortColumn> = {
  code: 'DESC',
  createdAt: 'DESC',
  updatedAt: 'DESC',
  receivedAt: 'DESC',
  validUntil: 'ASC',
  status: 'ASC',
};

/** Last changed first, like every list; the choice is remembered per browser. */
const DEFAULT_SORT: TableSort<QuotationSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...QUOTATION_STATUSES.map((value) => ({ value, label: value })),
];

/**
 * Every supplier quotation, across indents: who has been asked, who has
 * answered, and for how much. Opening one opens the indent it belongs to,
 * where it is compared with the others.
 */
export function QuotationsTab({
  refreshKey,
  onOpen,
}: {
  refreshKey: number;
  onOpen: (indentId: string) => void;
}) {
  const suppliers = useSupplierOptions(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [sort, setSort] = usePersistentSort('reorder.quotations', DEFAULT_SORT, SORT_DIRECTIONS);
  const [rows, setRows] = useState<PurchaseQuotation[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filterKey = [search.trim(), status, supplierId, sortParam(sort)].join('|');
  const { page, pageSize, setPage, setPageSize } = usePageState(filterKey);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await purchaseIndentApi.listQuotations({
        page,
        limit: pageSize,
        sortBy: sortParam(sort),
        search: search.trim() || undefined,
        status: status || undefined,
        supplierId: supplierId || undefined,
      });
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (caught) {
      setRows([]);
      setTotal(0);
      setError(errorText(caught, 'Quotations could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, sort, search, status, supplierId]);

  useDebouncedLoadEffect(load, [load, refreshKey], 300);

  const sortBy = (column: string) =>
    setSort((current) => toggleSort(current, column as QuotationSortColumn, SORT_DIRECTIONS));
  const hasFilters = Boolean(search.trim() || status || supplierId);
  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setSupplierId('');
  };

  const supplierOptions = useMemo(() => supplierFilterOptions(suppliers), [suppliers]);

  // The API's quotation rows carry no updatedAt, so there is no Date modified column.
  const columns = useMemo<ColumnDef<PurchaseQuotation>[]>(
    () => [
      {
        id: 'code',
        header: 'Quotation',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground tabular-nums">{row.code}</div>
            {row.supplierRef && <div className="text-[11px] text-muted-foreground">Ref {row.supplierRef}</div>}
          </>
        ),
      },
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: row } }) => row.supplierName || '—',
      },
      {
        id: 'indent',
        header: 'Indent',
        cell: ({ row: { original: row } }) => (
          <button
            type="button"
            onClick={() => onOpen(row.indentId)}
            className="font-semibold text-primary-emphasis hover:underline tabular-nums"
          >
            {row.indentCode}
          </button>
        ),
      },
      {
        id: 'sent',
        header: 'Sent',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.sentAt ? formatDate(row.sentAt) : 'Not sent'}
            {row.sentVia && <div className="text-[11px]">{row.sentVia.replace(/,/g, ', ')}</div>}
          </>
        ),
      },
      {
        id: 'receivedAt',
        header: 'Received',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.receivedAt),
      },
      {
        id: 'validUntil',
        header: 'Valid until',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.validUntil),
      },
      {
        id: 'total',
        header: 'Quoted value',
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) =>
          row.status === 'Received' ? (
            <>
              <span className="font-semibold">{money(row.total)}</span>
              <div className="text-[11px] text-muted-foreground">{count(row.quotedLines)} lines</div>
            </>
          ) : (
            '—'
          ),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => <IndentStatusBadge status={row.status} />,
      },
      dateModifiedColumn<PurchaseQuotation>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowAction label={`Open ${row.indentCode}`} icon={Eye} onClick={() => onOpen(row.indentId)} />
        ),
      },
    ],
    [onOpen],
  );

  return (
    <div className="space-y-4">
      <PageHeader
        icon={FileText}
        title="Supplier quotations"
        subtitle="Requests sent and rates received, across all indents. Open one to compare it with the others on its indent."
      />

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Quotation, supplier ref, supplier or indent…"
          filters={
            <>
              <DataTableFilter label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
              <DataTableFilter
                label="Supplier"
                value={supplierId}
                onChange={setSupplierId}
                options={supplierOptions}
                className="w-full sm:w-56"
              />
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
          noun="quotations"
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
              'No quotation matches these filters.'
            ) : (
              'No supplier has been asked to quote yet.'
            )
          }
        />
      </div>
    </div>
  );
}
