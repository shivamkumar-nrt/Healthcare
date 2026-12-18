'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { accountsApi, type CashBankAccount, type CashBankBook } from '@/lib/api/accountsApi';
import { useRBAC } from '@/lib/rbacStore';
import {
  accountsOfKind,
  balanceSide,
  combineBook,
  sortRows,
  type BookRow,
  type MoneyBookKind,
} from '@/lib/accountsBooks';
import { count, formatDate, money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DateRange, LoadError, StatTile, errorText } from './AccountsParts';
import { AutoPostingStatusLine } from './AutoPostingStatusLine';
import { CsvButton, SectionTitle } from './ListParts';

type BookColumn = 'date' | 'voucherNo' | 'ledgerName' | 'receipt' | 'payment';

const BOOK_DIRECTIONS = {
  date: 'ASC',
  voucherNo: 'ASC',
  ledgerName: 'ASC',
  receipt: 'DESC',
  payment: 'DESC',
} as const;

const ALL = '';

/** The opening balance, drawn as the first line of a chronological book. */
type BookLine = BookRow & { isOpeningLine?: boolean };

/** `₹1,200.00 Dr` */
export function signed(netDebit: number): string {
  const { amount, side } = balanceSide(netDebit);
  return `${money(amount)} ${side}`;
}

/**
 * A cash or bank book over a period: opening, every receipt and payment, a
 * running balance, and the close - for one account or all of that kind.
 *
 * Built from `books/cash-bank`, which returns every money ledger with its own
 * statement; the Cash Book keeps the Cash-in-Hand ones and the Bank Book the
 * Bank Accounts ones. Only posted vouchers are in it.
 */
export function MoneyBook({
  kind,
  from,
  to,
  onFrom,
  onTo,
}: {
  kind: MoneyBookKind;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  const noun = kind === 'cash' ? 'cash' : 'bank';
  const [book, setBook] = useState<CashBankBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [ledgerId, setLedgerId] = useState<string>(ALL);
  const { activeBranch, activeClinicBranch } = useRBAC();
  const branchId = activeBranch.branchId ?? undefined;

  const load = useCallback(async () => {
    if (!from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setBook(await accountsApi.cashBankBook({ from, to, branchId }));
    } catch (failure) {
      setBook(null);
      setError(errorText(failure, `The ${noun} book could not be loaded.`));
    } finally {
      setIsLoading(false);
    }
  }, [from, to, noun, branchId]);

  useLoadEffect(load, [load]);

  const accounts = useMemo(() => accountsOfKind(book, kind), [book, kind]);
  const chosen = useMemo(
    () => (ledgerId ? accounts.filter((account) => account.ledgerId === ledgerId) : accounts),
    [accounts, ledgerId],
  );
  const view = useMemo(() => combineBook(chosen), [chosen]);

  const [sort, setSort] = usePersistentSort<BookColumn>(
    `accounts.${kind}Book`,
    { column: 'date', direction: 'ASC' },
    BOOK_DIRECTIONS,
  );
  const onSort = (column: BookColumn) => setSort((current) => toggleSort(current, column, BOOK_DIRECTIONS));
  const sorted = useMemo(
    () =>
      sort.column === 'date' && sort.direction === 'ASC'
        ? view.rows
        : sortRows<BookRow>(
            view.rows,
            (row) =>
              sort.column === 'receipt' || sort.column === 'payment'
                ? row[sort.column] || null
                : row[sort.column],
            sort.direction,
          ),
    [view.rows, sort],
  );
  const chronological = sort.column === 'date' && sort.direction === 'ASC';
  const lines = useMemo<BookLine[]>(
    () =>
      chronological && view.rows.length > 0
        ? [
            {
              key: 'opening',
              ledgerId: '',
              ledgerName: '',
              voucherId: '',
              voucherNo: null,
              voucherType: '',
              date: from,
              narration: null,
              referenceNo: null,
              receipt: 0,
              payment: 0,
              running: view.opening,
              isOpeningLine: true,
            },
            ...sorted,
          ]
        : sorted,
    [chronological, view.rows.length, view.opening, sorted, from],
  );
  const paged = usePagedRows(
    lines,
    `${kind}|${from}|${to}|${branchId ?? ''}|${ledgerId}|${sort.column}|${sort.direction}`,
  );

  const accountOptions = useMemo(
    () => [
      { value: ALL, label: `All ${noun} accounts` },
      ...accounts.map((account) => ({ value: account.ledgerId, label: account.name })),
    ],
    [accounts, noun],
  );

  const columns = useMemo<ColumnDef<BookLine>[]>(
    () => [
      {
        id: 'date',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.date),
      },
      {
        id: 'voucherNo',
        header: 'Voucher',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.isOpeningLine ? (
            'Opening balance'
          ) : (
            <>
              <div className="font-bold text-primary-emphasis">{row.voucherNo ?? '—'}</div>
              <div className="text-[11px] text-muted-foreground">{row.voucherType}</div>
            </>
          ),
      },
      {
        id: 'ledgerName',
        header: 'Account',
        enableSorting: true,
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.ledgerName,
      },
      {
        id: 'narration',
        header: 'Narration',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) =>
          row.isOpeningLine ? (
            ''
          ) : (
            <div className="max-w-64 truncate" title={row.narration ?? undefined}>
              {row.narration ?? '—'}
              {row.referenceNo && (
                <span className="ml-1 text-[11px] text-muted-foreground">({row.referenceNo})</span>
              )}
            </div>
          ),
      },
      {
        id: 'receipt',
        header: kind === 'cash' ? 'Receipt' : 'Deposit',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: row } }) => (row.receipt ? money(row.receipt) : ''),
      },
      {
        id: 'payment',
        header: kind === 'cash' ? 'Payment' : 'Withdrawal',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-warning-emphasis' },
        cell: ({ row: { original: row } }) => (row.payment ? money(row.payment) : ''),
      },
      {
        id: 'running',
        header: 'Balance',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => (
          <span className={!row.isOpeningLine && row.running < 0 ? 'text-danger-emphasis' : ''}>
            {signed(row.running)}
          </span>
        ),
      },
    ],
    [kind],
  );

  const accountColumns = useMemo<ColumnDef<CashBankAccount>[]>(
    () => [
      {
        id: 'name',
        header: 'Account',
        meta: { className: 'text-xs font-bold' },
        cell: ({ row: { original: account } }) => account.name,
      },
      {
        id: 'opening',
        header: 'Opening',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: account } }) => signed(account.openingDebit - account.openingCredit),
      },
      {
        id: 'receipts',
        header: kind === 'cash' ? 'Receipts' : 'Deposits',
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: account } }) => money(account.receipts),
      },
      {
        id: 'payments',
        header: kind === 'cash' ? 'Payments' : 'Withdrawals',
        meta: { align: 'right', className: 'text-xs tabular-nums text-warning-emphasis' },
        cell: ({ row: { original: account } }) => money(account.payments),
      },
      {
        id: 'closing',
        header: 'Closing',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: account } }) => signed(account.closingDebit - account.closingCredit),
      },
    ],
    [kind],
  );

  const csvRows = view.rows.map((row) => ({
    date: row.date,
    voucher: row.voucherNo ?? '',
    type: row.voucherType,
    account: row.ledgerName,
    narration: row.narration ?? '',
    reference: row.referenceNo ?? '',
    receipt: row.receipt || '',
    payment: row.payment || '',
    balance: signed(row.running),
  }));

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <StatTile
          label="Opening balance"
          value={book ? signed(view.opening) : '—'}
          // Ledger openings are entered once for the clinic and carry no
          // branch, so the API leaves them out of a branch's books.
          hint={
            branchId
              ? `${activeClinicBranch?.name ?? 'This branch'} only: clinic-wide opening balances are not included.`
              : undefined
          }
        />
        <StatTile
          label={kind === 'cash' ? 'Cash received' : 'Deposits'}
          value={book ? money(view.receipts) : '—'}
          tone="text-success-emphasis"
        />
        <StatTile
          label={kind === 'cash' ? 'Cash paid out' : 'Withdrawals'}
          value={book ? money(view.payments) : '—'}
          tone="text-warning-emphasis"
        />
        <StatTile
          label="Closing balance"
          value={book ? signed(view.closing) : '—'}
          tone={view.closing < 0 ? 'text-danger-emphasis' : 'text-primary-emphasis'}
          hint={view.closing < 0 ? `A ${noun} ledger in credit: money went out before it was entered.` : undefined}
        />
      </div>

      <AutoPostingStatusLine note="Only posted vouchers are in the books." />

      <section className="space-y-3">
        <SectionTitle
          title={`${kind === 'cash' ? 'Cash' : 'Bank'} book`}
          hint={chronological ? 'Oldest first, with the running balance.' : 'Re-sorted: the balance column is still each entry’s running balance in date order.'}
        />
        <DataTableToolbar
          filters={
            <>
              <div className="flex items-center gap-2 text-xs">
                <DateRange from={from} to={to} onFrom={onFrom} onTo={onTo} />
              </div>
              <DataTableFilter
                label={`${noun} account`}
                value={ledgerId}
                onChange={setLedgerId}
                options={accountOptions}
                className="w-full sm:w-52"
              />
            </>
          }
          isFiltered={ledgerId !== ALL}
          onReset={() => setLedgerId(ALL)}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={<CsvButton name={`${noun}-book-${from}-${to}.csv`} rows={csvRows} />}
        />
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.key}
          rowClassName={(row) => (row.isOpeningLine ? 'bg-muted/40 font-bold text-foreground' : 'text-foreground')}
          loading={isLoading}
          loadingText={`Loading the ${noun} book…`}
          noun="entries"
          stickyLastColumn={false}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as BookColumn)}
          emptyState={
            accounts.length === 0 && book
              ? `No ${noun} ledger in the chart of accounts yet.`
              : `No ${noun} moved in this period.`
          }
          footerContent={
            view.rows.length > 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs tabular-nums font-black text-primary-emphasis">
                <span>
                  Totals &amp; closing balance &bull; {count(accounts.length)} {noun} account
                  {accounts.length === 1 ? '' : 's'}
                </span>
                <span className="flex flex-wrap gap-x-5">
                  <span>
                    {kind === 'cash' ? 'Receipts' : 'Deposits'} {money(view.receipts)}
                  </span>
                  <span>
                    {kind === 'cash' ? 'Payments' : 'Withdrawals'} {money(view.payments)}
                  </span>
                  <span>Closing {signed(view.closing)}</span>
                </span>
              </div>
            ) : undefined
          }
        />
      </section>

      {accounts.length > 1 && (
        <section className="space-y-3">
          <SectionTitle title={`By ${noun} account`} hint="Click an account to show only its entries; click it again for all." />
          <DataTable
            columns={accountColumns}
            data={accounts}
            getRowId={(account) => account.ledgerId}
            onRowClick={(account) => setLedgerId(account.ledgerId === ledgerId ? ALL : account.ledgerId)}
            rowClassName={(account) => `text-foreground ${account.ledgerId === ledgerId ? 'bg-primary/5' : ''}`}
            noun={`${noun} accounts`}
            stickyLastColumn={false}
          />
        </section>
      )}
    </div>
  );
}
