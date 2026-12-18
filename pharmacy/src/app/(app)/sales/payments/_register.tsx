'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Download } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  PAYMENT_ENTRY_TYPES,
  PAYMENT_METHODS,
  PAYMENTS_LIST_LIMIT,
  reconciliationApi,
  type PaymentRow,
  type PaymentsSummary,
} from '@/lib/api/reconciliationApi';
import {
  ENTRY_TYPE_LABEL,
  entryTypeLabel,
  mergeOperatorOptions,
  paymentsCsv,
  type OperatorOption,
} from '@/lib/reconciliation';
import { csvFileName } from '@/lib/analyticsReports';
import { count, daysAgoIso, formatDate, money, moneyWhole, todayIso } from '@/lib/format';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { downloadCsv } from '@/components/accounts/AccountsParts';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, inputClass, buttonClass } from '@/components/ui/form';
import { errorText, KpiTile } from '../invoices/_parts';

type RegisterSortColumn = 'date' | 'amount';

const REGISTER_SORT_DIRECTIONS: SortDirections<RegisterSortColumn> = { date: 'DESC', amount: 'DESC' };

/** Newest payment first - a ledger has no edits, so no Date modified; the operator's pick is remembered. */
const REGISTER_DEFAULT_SORT: TableSort<RegisterSortColumn> = { column: 'date', direction: 'DESC' };

const METHOD_OPTIONS = [
  { value: '', label: 'All tenders' },
  ...PAYMENT_METHODS.map((option) => ({ value: option, label: option })),
];

/** The same last 30 days as Invoices and the Sales Register open on. */
const DEFAULT_DAYS = 30;

const ENTRY_TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  ...PAYMENT_ENTRY_TYPES.map((option) => ({ value: option, label: ENTRY_TYPE_LABEL[option] ?? option })),
];

/**
 * Every tender in a window, one row each (`GET pos/payments`), with totals of
 * the whole filtered set (`GET pos/payments/summary`).
 *
 * Rows are dated by when the money moved and signed the way the day-end
 * drawer nets them, so a refund or an adjustment reads negative. Sorting is
 * the server's; the list is capped at 500 like the bill list, and the tiles
 * are not - they total everything the filters match.
 */
export default function RegisterTab() {
  const { activePharmacyId } = useRBAC();
  const [dateFrom, setDateFrom] = useState(daysAgoIso(DEFAULT_DAYS));
  const [dateTo, setDateTo] = useState(todayIso());
  const [method, setMethod] = useState('');
  const [entryType, setEntryType] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [sort, setSort] = usePersistentSort('sales.payments.register', REGISTER_DEFAULT_SORT, REGISTER_SORT_DIRECTIONS);

  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [summary, setSummary] = useState<PaymentsSummary | null>(null);
  const [operators, setOperators] = useState<OperatorOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const filter = {
      dateFrom,
      dateTo,
      method,
      entryType,
      operatorId,
      pharmacyId: activePharmacyId ?? undefined,
    };
    try {
      const [nextRows, nextSummary] = await Promise.all([
        reconciliationApi.listPayments({
          ...filter,
          sortBy: sort.column,
          sortOrder: sort.direction,
          limit: PAYMENTS_LIST_LIMIT,
        }),
        reconciliationApi.paymentsSummary(filter),
      ]);
      setRows(nextRows);
      setSummary(nextSummary);
      setOperators((current) => mergeOperatorOptions(current, nextSummary));
      setError(null);
    } catch (err) {
      setRows([]);
      setSummary(null);
      setError(errorText(err, 'The payments could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, method, entryType, operatorId, sort, activePharmacyId]);

  useDebouncedLoadEffect(load, [load], 300);

  const paged = usePagedRows(
    rows,
    `${dateFrom}|${dateTo}|${method}|${entryType}|${operatorId}|${sort.column}|${sort.direction}|${activePharmacyId ?? ''}`,
  );
  const methodTiles = useMemo(() => summary?.byMethod ?? [], [summary]);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as RegisterSortColumn, REGISTER_SORT_DIRECTIONS));

  const isFiltered =
    dateFrom !== daysAgoIso(DEFAULT_DAYS) ||
    dateTo !== todayIso() ||
    method !== '' ||
    entryType !== '' ||
    operatorId !== '';
  const resetFilters = () => {
    setDateFrom(daysAgoIso(DEFAULT_DAYS));
    setDateTo(todayIso());
    setMethod('');
    setEntryType('');
    setOperatorId('');
  };

  const operatorOptions = useMemo(
    () => [
      { value: '', label: 'All operators' },
      ...operators.map((option) => ({ value: option.id, label: option.name })),
    ],
    [operators],
  );

  // Payment rows are worked out from the bills' tenders, not stored records
  // of their own, so there is no Date modified column.
  const columns = useMemo<ColumnDef<PaymentRow>[]>(
    () => [
      {
        id: 'date',
        header: 'Paid on',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDate(row.paymentDate)}
            {row.collectedOn && row.invoiceDate && row.collectedOn !== row.invoiceDate && (
              <div className="text-[11px] text-muted-foreground">billed {formatDate(row.invoiceDate)}</div>
            )}
          </>
        ),
      },
      {
        id: 'invoice',
        header: 'Invoice',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis font-bold' },
        cell: ({ row: { original: row } }) => row.invoiceNumber ?? '—',
      },
      {
        id: 'customer',
        header: 'Customer',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.customerName ?? '—',
      },
      {
        id: 'type',
        header: 'Type',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => entryTypeLabel(row),
      },
      {
        id: 'method',
        header: 'Tender',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">{row.method}</div>
            {row.referenceNo && (
              <div className="text-[11px] text-muted-foreground tabular-nums">{row.referenceNo}</div>
            )}
          </>
        ),
      },
      {
        id: 'operator',
        header: 'Operator',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.operatorName,
      },
      {
        id: 'pharmacy',
        header: 'Pharmacy',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.pharmacyName ?? row.branchName ?? '—',
      },
      {
        id: 'amount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => (
          <span className={row.amount < 0 ? 'text-danger-emphasis' : 'text-foreground'}>{money(row.amount)}</span>
        ),
      },
    ],
    [],
  );

  const exportCsv = () => downloadCsv(csvFileName('payments register', dateFrom, dateTo), paymentsCsv(rows));

  const totals = summary?.totals;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile
          label="Collected"
          value={totals ? moneyWhole(totals.collected) : '—'}
          tone="text-success-emphasis"
        />
        <KpiTile
          label="Refunded"
          value={totals ? moneyWhole(totals.refunded) : '—'}
          tone="text-danger-emphasis"
          hint="Refunds and adjustments"
        />
        <KpiTile label="Net" value={totals ? moneyWhole(totals.net) : '—'} tone="text-primary-emphasis" />
        <KpiTile
          label="Payments"
          value={totals ? count(totals.count - (totals.refundCount ?? 0)) : '—'}
          hint={
            summary
              ? [
                  totals?.refundCount
                    ? `${count(totals.refundCount)} refund${totals.refundCount === 1 ? '' : 's'}`
                    : null,
                  `${formatDate(summary.period.from)} to ${formatDate(summary.period.to)}`,
                ]
                  .filter(Boolean)
                  .join(' • ')
              : undefined
          }
        />
      </div>

      {methodTiles.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {methodTiles.map((entry) => (
            <KpiTile
              key={entry.method}
              label={`${entry.method} (net)`}
              value={moneyWhole(entry.net)}
              hint={`${count(entry.count - (entry.refundCount ?? 0))} payment${
                entry.count - (entry.refundCount ?? 0) === 1 ? '' : 's'
              }${entry.refunded > 0 ? ` • ${money(entry.refunded)} out` : ''}`}
            />
          ))}
        </div>
      )}

      {summary?.truncated && (
        <Notice tone="warning">
          More payments matched than the totals read in one pass; these figures cover the latest of them. Narrow
          the dates for a complete total.
        </Notice>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Paid
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo}
                  onChange={(event) => setDateFrom(event.target.value || daysAgoIso(DEFAULT_DAYS))}
                  aria-label="Paid from"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom}
                  max={todayIso()}
                  onChange={(event) => setDateTo(event.target.value || todayIso())}
                  aria-label="Paid to"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <DataTableFilter
                label="Tender"
                value={method}
                onChange={setMethod}
                options={METHOD_OPTIONS}
                className="w-full sm:w-32"
              />
              <DataTableFilter
                label="Type"
                value={entryType}
                onChange={setEntryType}
                options={ENTRY_TYPE_OPTIONS}
                className="w-full sm:w-36"
              />
              <DataTableFilter
                label="Operator"
                value={operatorId}
                onChange={setOperatorId}
                options={operatorOptions}
                className="w-full sm:w-44"
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <button
              type="button"
              onClick={exportCsv}
              disabled={rows.length === 0}
              className={buttonClass.secondary}
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
          }
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="payments"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : (
              'No payments match these filters.'
            )
          }
          footerContent={
            rows.length >= PAYMENTS_LIST_LIMIT ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing {count(PAYMENTS_LIST_LIMIT)} of {count(totals?.count ?? rows.length)} payments in this
                sort order - narrow the filters to see the rest. The tiles above cover all of them.
              </p>
            ) : undefined
          }
        />
      </div>
    </div>
  );
}
