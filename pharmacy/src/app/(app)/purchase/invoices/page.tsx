'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { FileText, IndianRupee, Plus } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  SUPPLIER_BILL_STATUSES,
  purchaseDocsApi,
  type DueSchedule,
  type PayablesAgeing,
  type SupplierBill,
} from '@/lib/api/purchaseApi';
import { sortRows } from '@/lib/purchaseDocs';
import { count, formatDate, money, moneyWhole, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Notice, SelectBox, Toggle, buttonClass } from '@/components/ui/form';
import {
  KpiTile,
  PageHeader,
  RowAction,
  StatusBadge,
  errorText,
  useSupplierOptions,
  type SupplierOption,
} from '../orders/purchaseParts';
import { ListError, ToolbarDateRange, supplierFilterOptions } from '../_listParts';
import { BillForm } from './BillForm';
import { PayForm } from './PayForm';

type PlanRow = DueSchedule['suppliers'][number];

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...SUPPLIER_BILL_STATUSES.map((value) => ({ value, label: value })),
];

type BillSortColumn =
  | 'supplierBillNo'
  | 'supplierName'
  | 'billDate'
  | 'dueDate'
  | 'totalAmount'
  | 'outstandingAmount'
  | 'status'
  | 'updatedAt';

const BILL_SORT_DIRECTIONS: SortDirections<BillSortColumn> = {
  supplierBillNo: 'ASC',
  supplierName: 'ASC',
  billDate: 'DESC',
  dueDate: 'ASC',
  totalAmount: 'DESC',
  outstandingAmount: 'DESC',
  status: 'ASC',
  updatedAt: 'DESC',
};

const BILL_SORT_VALUE: Record<BillSortColumn, (row: SupplierBill) => string | number | null> = {
  supplierBillNo: (row) => row.supplierBillNo,
  supplierName: (row) => row.supplierName,
  billDate: (row) => row.billDate,
  dueDate: (row) => row.dueDate,
  totalAmount: (row) => row.totalAmount,
  outstandingAmount: (row) => row.outstandingAmount,
  status: (row) => row.status,
  updatedAt: (row) => (row.updatedAt ? Date.parse(row.updatedAt) || null : null),
};

/** Last changed first, like every list; the choice is remembered per browser. */
const BILL_DEFAULT_SORT: TableSort<BillSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const HORIZONS = [7, 15, 30, 60, 90] as const;

/**
 * Purchase invoices: the supplier's own bills, as payables.
 *
 * A bill is the supplier's document, not the order behind it — it carries
 * freight, scheme discount and dates the order never had — so it is keyed
 * from the paper. What is owed is summed from the payments allocated to each
 * bill, never typed. The tiles are the two payables reports: the due schedule
 * (what has to leave the bank in the next few days, after debit notes) and
 * the ageing (how late the book already is).
 *
 * Reading bills and the payables reports takes the purchase or the books
 * permission (pharmacy.controller.ts `listSupplierBills`, `buildPayablesAgeing`,
 * `buildSupplierDueSchedule`); recording a bill or a payment takes purchase
 * alone (`createSupplierBill`, `createSupplierPayment`) — CAN_EDIT_PURCHASE_PTR.
 */
type InvoiceView = 'bills' | 'plan';

export default function PurchaseInvoicesPage() {
  // The bills and the payment plan are two views of what is owed; one shows at a time.
  const [view, setView] = useState<InvoiceView>('bills');
  const { currentUser, hasAccess } = useRBAC();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canRead = canPurchase || hasAccess('CAN_VIEW_ACCOUNTING');
  const writeHelp = permissionHelp('record supplier bills or payments', currentUser?.role, [
    'tenant:pharmacy.inventory:purchase',
  ]);

  // The option list is a purchase or stock read; a books-only role builds its
  // supplier filter from the bills it can see instead.
  const supplierOptions = useSupplierOptions(canPurchase);

  const [supplierId, setSupplierId] = useState('');
  const [status, setStatus] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [outstandingOnly, setOutstandingOnly] = useState(true);
  const [horizon, setHorizon] = useState<number>(30);

  const [bills, setBills] = useState<SupplierBill[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ageing, setAgeing] = useState<PayablesAgeing | null>(null);
  const [schedule, setSchedule] = useState<DueSchedule | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isRecording, setIsRecording] = useState(false);
  const [paying, setPaying] = useState<SupplierBill[] | null>(null);

  const [sort, setSort] = usePersistentSort('purchase.invoices', BILL_DEFAULT_SORT, BILL_SORT_DIRECTIONS);

  const load = useCallback(async () => {
    if (!canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const rows = await purchaseDocsApi.listSupplierBills({
        supplierId: supplierId || undefined,
        status: status || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        outstandingOnly,
      });
      setBills(rows);
      // A bill settled or filtered away cannot stay picked for payment.
      setSelected((current) => new Set([...current].filter((id) => rows.some((row) => row.id === id))));
    } catch (caught) {
      setBills([]);
      setError(errorText(caught, 'Supplier bills could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canRead, supplierId, status, dateFrom, dateTo, outstandingOnly]);

  useDebouncedLoadEffect(load, [load], 250);

  const loadReports = useCallback(async () => {
    if (!canRead) return;
    const [nextAgeing, nextSchedule] = await Promise.all([
      purchaseDocsApi.payablesAgeing().catch(() => null),
      // The plan follows the supplier filter, narrowed on the server.
      purchaseDocsApi.dueSchedule({ withinDays: horizon, supplierId: supplierId || undefined }).catch(() => null),
    ]);
    setAgeing(nextAgeing);
    setSchedule(nextSchedule);
  }, [canRead, horizon, supplierId]);

  useDebouncedLoadEffect(loadReports, [loadReports], 0);

  const reload = async () => {
    await Promise.all([load(), loadReports()]);
  };

  const sorted = useMemo(() => sortRows(bills, BILL_SORT_VALUE[sort.column], sort.direction), [bills, sort]);
  const filterKey = [supplierId, status, dateFrom, dateTo, outstandingOnly, sort.column, sort.direction].join('|');
  const paged = usePagedRows(sorted, filterKey);

  const suppliers: SupplierOption[] = useMemo(() => {
    if (supplierOptions.length) return supplierOptions;
    const seen = new Map<string, SupplierOption>();
    for (const bill of bills) {
      if (!seen.has(bill.supplierId)) seen.set(bill.supplierId, { id: bill.supplierId, name: bill.supplierName ?? 'Supplier' });
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [supplierOptions, bills]);

  const selectedBills = useMemo(() => bills.filter((bill) => selected.has(bill.id)), [bills, selected]);
  const selectedSupplier = selectedBills[0]?.supplierId ?? null;
  const today = todayIso();

  const toggle = useCallback(
    (bill: SupplierBill) =>
      setSelected((current) => {
        const next = new Set(current);
        if (next.has(bill.id)) next.delete(bill.id);
        else next.add(bill.id);
        return next;
      }),
    [],
  );

  const hasFilters = Boolean(supplierId || status || dateFrom || dateTo);
  // "Outstanding only" is on by default, so turning it off counts as filtering.
  const isFiltered = hasFilters || !outstandingOnly;
  const resetFilters = () => {
    setSupplierId('');
    setStatus('');
    setDateFrom('');
    setDateTo('');
    setOutstandingOnly(true);
  };
  const sortBy = (column: string) =>
    setSort((current) => toggleSort(current, column as BillSortColumn, BILL_SORT_DIRECTIONS));
  const supplierFilter = useMemo(() => supplierFilterOptions(suppliers), [suppliers]);

  const billColumns = useMemo<ColumnDef<SupplierBill>[]>(
    () => ([
      {
        id: 'pick',
        header: () => <span className="sr-only">Pick for payment</span>,
        meta: { className: 'w-8', headerClassName: 'w-8' },
        cell: ({ row: { original: bill } }) => {
          const payable = bill.outstandingAmount > 0 && bill.status !== 'Cancelled';
          const otherSupplier = selectedSupplier !== null && selectedSupplier !== bill.supplierId;
          return (
            <input
              type="checkbox"
              checked={selected.has(bill.id)}
              disabled={!canPurchase || !payable || otherSupplier}
              onChange={() => toggle(bill)}
              aria-label={`Pick bill ${bill.supplierBillNo} for payment`}
              title={otherSupplier ? 'A payment goes to one supplier' : undefined}
            />
          );
        },
      },
      {
        id: 'supplierBillNo',
        header: 'Bill',
        enableSorting: true,
        cell: ({ row: { original: bill } }) => (
          <>
            <div className="font-semibold text-foreground tabular-nums">{bill.supplierBillNo}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{bill.code}</div>
          </>
        ),
      },
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: bill } }) => (
          <Link href={`/suppliers/${bill.supplierId}`} className="hover:text-primary-emphasis hover:underline">
            {bill.supplierName ?? '—'}
          </Link>
        ),
      },
      {
        id: 'billDate',
        header: 'Dated',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: bill } }) => formatDate(bill.billDate),
      },
      {
        id: 'dueDate',
        header: 'Due',
        enableSorting: true,
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: bill } }) => {
          const payable = bill.outstandingAmount > 0 && bill.status !== 'Cancelled';
          const overdue = payable && Boolean(bill.dueDate) && (bill.dueDate as string) < today;
          return bill.dueDate ? (
            <span className={overdue ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'}>
              {formatDate(bill.dueDate)}
            </span>
          ) : (
            <span className="text-warning-emphasis">not set</span>
          );
        },
      },
      {
        id: 'totalAmount',
        header: 'Total',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.totalAmount),
      },
      {
        id: 'paidAmount',
        header: 'Paid',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.paidAmount),
      },
      {
        id: 'outstandingAmount',
        header: 'Outstanding',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.outstandingAmount),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: bill } }) => <StatusBadge status={bill.status} />,
      },
      dateModifiedColumn<SupplierBill>((bill) => bill.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: bill } }) =>
          canPurchase && bill.outstandingAmount > 0 && bill.status !== 'Cancelled' ? (
            <RowAction label={`Pay bill ${bill.supplierBillNo}`} icon={IndianRupee} onClick={() => setPaying([bill])} />
          ) : null,
      },
      // Picking bills and paying them both need purchase: a read-only viewer
      // (accounting) gets neither column rather than empty ones.
    ] as ColumnDef<SupplierBill>[]).filter((column) => canPurchase || (column.id !== 'pick' && column.id !== 'actions')),
    [canPurchase, selected, selectedSupplier, today, toggle],
  );

  // The due schedule's per-supplier plan: computed, not stored, so no Date modified.
  const planColumns = useMemo<ColumnDef<PlanRow>[]>(
    () => [
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: row } }) => (
          <button
            type="button"
            onClick={() => setSupplierId(row.supplierId)}
            className="hover:text-primary-emphasis font-medium"
            title="Show this supplier's bills"
          >
            {row.supplierName}
          </button>
        ),
      },
      {
        id: 'earliestDueDate',
        header: 'Earliest due',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.earliestDueDate),
      },
      {
        id: 'bills',
        header: 'Bills',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.bills.length),
      },
      {
        id: 'overdue',
        header: 'Overdue',
        meta: { align: 'right', className: 'tabular-nums text-danger-emphasis' },
        cell: ({ row: { original: row } }) => (row.overdue > 0 ? money(row.overdue) : '—'),
      },
      {
        id: 'dueWithinHorizon',
        header: 'Due in window',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.dueWithinHorizon),
      },
      {
        id: 'availableCredit',
        header: 'Debit notes',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (row.availableCredit > 0 ? money(row.availableCredit) : '—'),
      },
      {
        id: 'cashRequired',
        header: 'Cash required',
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.cashRequired),
      },
    ],
    [],
  );

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open supplier bills', currentUser?.role, [
          'tenant:pharmacy.inventory:purchase',
          'tenant:pharmacy.accounting:read',
        ])}
      </PermissionNote>
    );
  }

  const overdueBucket = schedule?.buckets.find((bucket) => bucket.key === 'overdue');
  const undatedBucket = schedule?.buckets.find((bucket) => bucket.key === 'undated');


  const viewTabs = (
    <div
      role="tablist"
      aria-label="Purchase invoice view"
      className="order-first flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border text-xs shrink-0"
    >
      {(
        [
          ['bills', 'Bills'],
          ['plan', 'Payment plan'],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={view === key}
          onClick={() => setView(key)}
          className={`h-full px-3 rounded-md text-xs font-bold transition-all ${
            view === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileText}
        title="Purchase invoices"
        subtitle="Supplier bills, what is still owed on each, and what falls due next."
        actions={
          canPurchase ? (
            <>
              <button
                type="button"
                onClick={() => setPaying(selectedBills)}
                disabled={selectedBills.length === 0}
                title={selectedBills.length ? undefined : 'Tick the bills to pay first'}
                className={buttonClass.secondary}
              >
                <IndianRupee className="w-4 h-4" /> Pay {selectedBills.length ? `${selectedBills.length} selected` : 'selected'}
              </button>
              <button type="button" onClick={() => setIsRecording(true)} className={buttonClass.primary}>
                <Plus className="w-4 h-4 stroke-[2.5]" /> Record a bill
              </button>
            </>
          ) : undefined
        }
      />

      {!canPurchase && <PermissionNote>{writeHelp}</PermissionNote>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Outstanding"
          value={ageing ? moneyWhole(ageing.outstanding) : '—'}
          hint={ageing ? `As of ${formatDate(ageing.asOfDate)}` : 'Ageing not available'}
          tone="primary"
        />
        <KpiTile
          label="Overdue"
          value={schedule ? moneyWhole(schedule.totals.overdue) : '—'}
          hint={overdueBucket ? `${count(overdueBucket.billCount)} bill${overdueBucket.billCount === 1 ? '' : 's'}` : undefined}
          tone={schedule && schedule.totals.overdue > 0 ? 'danger' : 'foreground'}
        />
        <KpiTile
          label={`Due within ${horizon} days`}
          value={schedule ? moneyWhole(schedule.totals.dueWithinHorizon) : '—'}
          hint="Including what is already overdue"
          tone="warning"
        />
        <KpiTile
          label="Cash to arrange"
          value={schedule ? moneyWhole(schedule.totals.cashRequired) : '—'}
          hint={schedule ? `After ${money(schedule.totals.availableCredit)} of debit notes` : undefined}
          tone="info"
        />
      </div>

      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] font-bold text-muted-foreground">Ageing of what is owed</div>
          <label className="flex items-center gap-2 text-[11px] font-semibold text-muted-foreground">
            Plan ahead
            <span className="w-28">
              <SelectBox compact value={horizon} onChange={(value) => setHorizon(Number(value))} aria-label="Days to plan ahead">
                {HORIZONS.map((days) => (
                  <option key={days} value={days}>
                    {days} days
                  </option>
                ))}
              </SelectBox>
            </span>
          </label>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
          {(ageing?.totals ?? []).map((bucket) => (
            <div key={bucket.bucket} className="p-3 rounded-xl bg-background border border-border">
              <div className="text-[11px] text-muted-foreground font-bold">{bucket.label}</div>
              <div
                className={`tabular-nums font-black mt-1 ${
                  bucket.bucket === 'over90' || bucket.bucket === 'days61To90'
                    ? 'text-danger-emphasis'
                    : bucket.bucket === 'notDue'
                      ? 'text-foreground'
                      : 'text-warning-emphasis'
                }`}
              >
                {moneyWhole(bucket.outstanding)}
              </div>
              <div className="text-[11px] text-muted-foreground tabular-nums">
                {count(bucket.billCount)} bill{bucket.billCount === 1 ? '' : 's'}
              </div>
            </div>
          ))}
          {!ageing && <p className="col-span-full text-muted-foreground">The ageing report could not be read.</p>}
        </div>
        {undatedBucket && undatedBucket.billCount > 0 && (
          <Notice tone="warning">{schedule?.note}</Notice>
        )}
        {ageing && ageing.pendingReturnTotal > 0 && (
          <Notice tone="info">
            {money(ageing.pendingReturnTotal)} in returns is claimed from suppliers and not yet credited.{' '}
            {ageing.pendingReturnNote}
          </Notice>
        )}
      </div>

      {selectedBills.length > 0 && (
        <Notice tone="info">
          {count(selectedBills.length)} bill{selectedBills.length === 1 ? '' : 's'} picked,{' '}
          {money(selectedBills.reduce((sum, bill) => sum + bill.outstandingAmount, 0))} outstanding. A payment goes to one
          supplier, so bills from others cannot be ticked alongside.{' '}
          <button type="button" onClick={() => setSelected(new Set())} className="font-bold underline underline-offset-2">
            Clear
          </button>
        </Notice>
      )}

      {view === 'bills' && (
        <div className="space-y-3">
          <DataTableToolbar
            filters={
              <>
                {viewTabs}
                <DataTableFilter
                  label="Supplier"
                  value={supplierId}
                  onChange={setSupplierId}
                  options={supplierFilter}
                  className="w-full sm:w-56"
                />
                <DataTableFilter label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
                <ToolbarDateRange from={dateFrom} to={dateTo} onFrom={setDateFrom} onTo={setDateTo} />
                <Toggle label="Outstanding only" on={outstandingOnly} onChange={setOutstandingOnly} />
              </>
            }
            isFiltered={isFiltered}
            onReset={resetFilters}
            onRefresh={() => void reload()}
            isRefreshing={isLoading}
          />

          <DataTable
            columns={billColumns}
            data={error ? [] : paged.pageRows}
            getRowId={(bill) => bill.id}
            rowClassName={(bill) => (selected.has(bill.id) ? 'bg-primary/5' : '')}
            loading={isLoading}
            noun="bills"
            total={error ? 0 : paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            sort={sort}
            onSort={sortBy}
            emptyState={
              error ? (
                <ListError error={error} onRetry={() => void load()} />
              ) : outstandingOnly && !hasFilters ? (
                'Nothing is owed on any recorded bill.'
              ) : hasFilters ? (
                'No bill matches these filters.'
              ) : (
                'No supplier bills recorded yet.'
              )
            }
          />
        </div>
      )}

      {view === 'plan' && (
        <div className="space-y-3">
          <DataTableToolbar
            filters={
              <>
                {viewTabs}
                <span className="text-[11px] font-bold text-muted-foreground">
                  Next {schedule?.horizonDays ?? 30} days, soonest first
                </span>
              </>
            }
            onRefresh={() => void loadReports()}
          />
          <DataTable
            columns={planColumns}
            data={schedule?.suppliers ?? []}
            getRowId={(row) => row.supplierId}
            noun="suppliers"
            stickyLastColumn={false}
            emptyState="Nothing falls due in this window."
          />
        </div>
      )}

      {isRecording && (
        <BillForm
          suppliers={suppliers}
          onClose={() => setIsRecording(false)}
          onSaved={() => {
            setIsRecording(false);
            void reload();
          }}
        />
      )}

      {paying && (
        <PayForm
          bills={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            setSelected(new Set());
            void reload();
          }}
        />
      )}
    </div>
  );
}
