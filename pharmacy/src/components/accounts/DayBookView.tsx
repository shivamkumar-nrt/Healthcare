'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { accountsApi, VOUCHER_TYPES, type DayBook, type Voucher, type VoucherType } from '@/lib/api/accountsApi';
import { useRBAC } from '@/lib/rbacStore';
import { sortRows, voucherParties } from '@/lib/accountsBooks';
import { count, formatDate, money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DateRange, LoadError, StatTile, errorText } from './AccountsParts';
import { AutoBadge, AutoPostingStatusLine } from './AutoPostingStatusLine';
import { CsvButton, SectionTitle, VoucherLinesModal } from './ListParts';

type DayColumn = 'voucherDate' | 'voucherNo' | 'voucherType' | 'totalDebit' | 'updatedAt';

const DAY_DIRECTIONS = {
  voucherDate: 'ASC',
  voucherNo: 'ASC',
  voucherType: 'ASC',
  totalDebit: 'DESC',
  updatedAt: 'DESC',
} as const;

const VOUCHER_TYPE_OPTIONS = [
  { value: '', label: 'Every voucher type' },
  ...VOUCHER_TYPES.map((value) => ({ value, label: value })),
];

const COLUMNS: ColumnDef<Voucher>[] = [
  {
    id: 'voucherDate',
    header: 'Date',
    enableSorting: true,
    meta: { className: 'text-xs tabular-nums' },
    cell: ({ row: { original: voucher } }) => formatDate(voucher.voucherDate),
  },
  {
    id: 'voucherNo',
    header: 'Voucher',
    enableSorting: true,
    meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
    cell: ({ row: { original: voucher } }) => (
      <>
        {voucher.voucherNo ?? '—'}
        {voucher.isAuto && <AutoBadge />}
      </>
    ),
  },
  {
    id: 'voucherType',
    header: 'Type',
    enableSorting: true,
    meta: { className: 'text-xs' },
    cell: ({ row: { original: voucher } }) => voucher.voucherType,
  },
  {
    id: 'particulars',
    header: 'Particulars',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: voucher } }) => {
      const parties = voucherParties(voucher);
      return (
        <div className="max-w-72 truncate" title={voucher.narration ?? undefined}>
          {parties.party}
          {parties.money !== '—' && <span className="text-muted-foreground"> &bull; {parties.money}</span>}
        </div>
      );
    },
  },
  {
    id: 'totalDebit',
    header: 'Amount',
    enableSorting: true,
    meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
    cell: ({ row: { original: voucher } }) => money(voucher.totalDebit),
  },
  dateModifiedColumn<Voucher>((voucher) => voucher.updatedAt, { sortable: true }),
];

/**
 * The Day Book: every posted voucher of the period, of every type, with its
 * lines a click away. Cancelled and draft vouchers are not in it - the API
 * builds it from posted entries only.
 */
export function DayBookView({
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
  const [book, setBook] = useState<DayBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [open, setOpen] = useState<Voucher | null>(null);
  const [voucherType, setVoucherType] = useState<'' | VoucherType>('');
  const { activeBranch } = useRBAC();
  const branchId = activeBranch.branchId ?? undefined;

  const load = useCallback(async () => {
    if (!from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setBook(await accountsApi.dayBook({ from, to, branchId, ...(voucherType ? { voucherType } : {}) }));
    } catch (failure) {
      setBook(null);
      setError(errorText(failure, 'The day book could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [from, to, branchId, voucherType]);

  useLoadEffect(load, [load]);

  const [sort, setSort] = usePersistentSort<DayColumn>(
    'accounts.dayBook',
    { column: 'updatedAt', direction: 'DESC' },
    DAY_DIRECTIONS,
  );
  const onSort = (column: DayColumn) => setSort((current) => toggleSort(current, column, DAY_DIRECTIONS));
  const rows = useMemo(
    () => sortRows<Voucher>(book?.rows ?? [], (row) => row[sort.column], sort.direction),
    [book, sort],
  );
  const paged = usePagedRows(
    rows,
    `${from}|${to}|${branchId ?? ''}|${voucherType}|${sort.column}|${sort.direction}`,
  );

  const byType = useMemo(() => {
    const totals = new Map<string, number>();
    for (const voucher of book?.rows ?? []) {
      totals.set(voucher.voucherType, (totals.get(voucher.voucherType) ?? 0) + 1);
    }
    return [...totals.entries()].sort((a, b) => b[1] - a[1]);
  }, [book]);

  const isFiltered = voucherType !== '';

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <StatTile label="Posted vouchers" value={book ? count(book.voucherCount) : '—'} />
        <StatTile label="Total debit" value={book ? money(book.debit) : '—'} tone="text-success-emphasis" />
        <StatTile label="Total credit" value={book ? money(book.credit) : '—'} tone="text-warning-emphasis" />
        <StatTile
          label="Busiest book"
          value={byType[0] ? byType[0][0] : '—'}
          hint={byType[0] ? `${count(byType[0][1])} vouchers` : undefined}
        />
      </div>

      <AutoPostingStatusLine />

      <section className="space-y-3">
        <SectionTitle
          title="Day book"
          hint="Every posted entry of the period, in the order it was made. Click a row for its lines."
        />
        <DataTableToolbar
          filters={
            <>
              <div className="flex items-center gap-2 text-xs">
                <DateRange from={from} to={to} onFrom={onFrom} onTo={onTo} />
              </div>
              <DataTableFilter
                label="Voucher type"
                value={voucherType}
                onChange={(value) => setVoucherType(value as '' | VoucherType)}
                options={VOUCHER_TYPE_OPTIONS}
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={() => setVoucherType('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <CsvButton
              name={`day-book-${from}-${to}.csv`}
              rows={rows.flatMap((voucher) =>
                voucher.lines.map((line) => ({
                  date: voucher.voucherDate,
                  voucher: voucher.voucherNo ?? '',
                  type: voucher.voucherType,
                  ledger: line.ledgerName ?? '',
                  debit: line.debit || '',
                  credit: line.credit || '',
                  narration: line.narration ?? voucher.narration ?? '',
                })),
              )}
            />
          }
        />
        <DataTable
          columns={COLUMNS}
          data={paged.pageRows}
          getRowId={(voucher) => voucher.id}
          onRowClick={setOpen}
          rowClassName={() => 'text-foreground'}
          loading={isLoading}
          loadingText="Loading the day book…"
          noun="vouchers"
          stickyLastColumn={false}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as DayColumn)}
          emptyState="Nothing was posted in this period."
          footerContent={
            book && rows.length > 0 ? (
              <div className="flex items-center justify-between gap-3 text-xs tabular-nums font-black text-primary-emphasis">
                <span>
                  Debit {money(book.debit)} &bull; Credit {money(book.credit)}
                </span>
                <span>{money(book.debit)}</span>
              </div>
            ) : undefined
          }
        />
      </section>

      {open && <VoucherLinesModal voucher={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
