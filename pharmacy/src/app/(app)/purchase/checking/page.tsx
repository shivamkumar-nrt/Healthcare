'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, FileText, Scale, Search } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import type { PurchaseOrder } from '@/lib/pharmacyApi';
import {
  purchaseDocsApi,
  type RateVarianceRow,
  type UnbilledReceipt,
  type UnbilledReceipts,
} from '@/lib/api/purchaseApi';
import {
  comparePurchaseOrderWithReceipts,
  purchaseOrderQuery,
  receiptsForOrder,
  sortRows,
  RATE_TOLERANCE_PERCENT,
  type PoGrnCheck,
  type QtyCheck,
} from '@/lib/purchaseDocs';
import { count, formatDate, money, moneyWhole, percent, showPackQty, type QtyUnits } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { HoverInfo } from '@/components/ui/HoverInfo';
import { Notice, Segmented, SelectBox, inputClass, smallButtonClass } from '@/components/ui/form';
import {
  FilterBar,
  FilterField,
  KpiTile,
  PageHeader,
  StatusBadge,
  errorText,
  useSupplierOptions,
} from '../orders/purchaseParts';
import { ListError } from '../_listParts';
import { BillForm } from '../invoices/BillForm';
import ThreeWayMatchSection from './_match';

type CheckView = 'match' | 'unbilled' | 'rates' | 'order';

const VIEWS: ReadonlyArray<{ value: CheckView; label: string }> = [
  { value: 'match', label: 'Three-way match' },
  { value: 'unbilled', label: 'Received, not billed' },
  { value: 'rates', label: 'Rate variance' },
  { value: 'order', label: 'Order vs receipts' },
];

/**
 * Purchase checking: the places where what was ordered, what arrived and what
 * was billed can drift apart.
 *
 *  - **Three-way match** — the server's order ↔ receipt ↔ bill match
 *    (`GET reports/purchase-checking`): every match in a period with its
 *    status, value and tax variance, and the lines behind it.
 *  - **Received, not billed** — deliveries in stock with no supplier bill
 *    carrying their invoice number, so missing from every payables figure
 *    (`GET payables/unbilled-receipts`).
 *  - **Rate variance** — what each supplier last charged for the same item,
 *    against the cheapest (`GET payables/rate-variance`).
 *  - **Order vs receipts** — one order against the goods receipts written for
 *    it (`comparePurchaseOrderWithReceipts`). Kept beside the server match
 *    because it answers what that does not: whether the order line's own
 *    received quantity agrees with its receipts, and which batches arrived.
 *    `?po=` opens it on one order.
 *
 * The first three take purchase or the books permission (the match takes the
 * GRN register's grant); the order check reads orders, which take purchase
 * alone (pharmacy.controller.ts `purchase-orders/:id`).
 */
function PurchaseCheckingScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canRead = canPurchase || hasAccess('CAN_VIEW_ACCOUNTING');

  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const orderParam = searchParams.get('po');
  const viewParam = searchParams.get('view');
  const view: CheckView = orderParam
    ? 'order'
    : viewParam === 'unbilled' || viewParam === 'rates' || viewParam === 'order'
      ? viewParam
      : 'match';

  const showView = (next: CheckView) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('po');
    if (next === 'match') params.delete('view');
    else params.set('view', next);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const pickOrder = (orderId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('view');
    if (orderId) params.set('po', orderId);
    else {
      params.delete('po');
      params.set('view', 'order');
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open purchase checking', currentUser?.role, [
          'tenant:pharmacy.inventory:purchase',
          'tenant:pharmacy.accounting:read',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Scale}
        title="Purchase checking"
        subtitle="Where orders, deliveries and supplier bills disagree: unbilled stock, rate spreads, short deliveries."
        actions={
          <div className="w-full sm:w-[38rem]">
            <Segmented options={VIEWS} value={view} onChange={showView} ariaLabel="Check" />
          </div>
        }
      />

      {view === 'match' && (
        <ThreeWayMatchSection canPurchase={canPurchase} onOpenOrder={canPurchase ? pickOrder : undefined} />
      )}
      {view === 'unbilled' && <UnbilledSection canPurchase={canPurchase} />}
      {view === 'rates' && <RateVarianceSection />}
      {view === 'order' &&
        (canPurchase ? (
          <OrderCheckSection orderId={orderParam} onPick={pickOrder} />
        ) : (
          <PermissionNote>
            {permissionHelp('read purchase orders', currentUser?.role, ['tenant:pharmacy.inventory:purchase'])}
          </PermissionNote>
        ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Received, not billed
// ---------------------------------------------------------------------------

type UnbilledSortColumn = 'code' | 'receivedOn' | 'supplierName' | 'value';

const UNBILLED_SORT_DIRECTIONS: SortDirections<UnbilledSortColumn> = {
  code: 'DESC',
  receivedOn: 'DESC',
  supplierName: 'ASC',
  value: 'DESC',
};

const UNBILLED_SORT_VALUE: Record<UnbilledSortColumn, (row: UnbilledReceipt) => string | number> = {
  code: (row) => row.code,
  receivedOn: (row) => row.receivedOn,
  supplierName: (row) => row.supplierName,
  value: (row) => row.value,
};

/** A report with no Date modified: latest delivery first, remembered per browser. */
const UNBILLED_DEFAULT_SORT: TableSort<UnbilledSortColumn> = { column: 'receivedOn', direction: 'DESC' };

function UnbilledSection({ canPurchase }: { canPurchase: boolean }) {
  const [report, setReport] = useState<UnbilledReceipts | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [billing, setBilling] = useState<UnbilledReceipt | null>(null);
  const suppliers = useSupplierOptions(canPurchase);
  const [sort, setSort] = usePersistentSort('purchase.checking.unbilled', UNBILLED_DEFAULT_SORT, UNBILLED_SORT_DIRECTIONS);
  const onSort = (column: UnbilledSortColumn) =>
    setSort((current) => toggleSort(current, column, UNBILLED_SORT_DIRECTIONS));

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setReport(await purchaseDocsApi.unbilledReceipts());
    } catch (caught) {
      setReport(null);
      setError(errorText(caught, 'Unbilled deliveries could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useDebouncedLoadEffect(load, [load], 0);

  const shown = useMemo(() => {
    const needle = term.trim().toLowerCase();
    const rows = (report?.rows ?? []).filter(
      (row) =>
        !needle ||
        [row.code, row.supplierName, row.supplierInvoiceNo].some((value) => (value ?? '').toLowerCase().includes(needle)),
    );
    return sortRows(rows, UNBILLED_SORT_VALUE[sort.column], sort.direction);
  }, [report, term, sort]);
  const paged = usePagedRows(shown, `${term.trim()}|${sort.column}|${sort.direction}`);

  const rows = report?.rows ?? [];
  const noInvoiceNo = rows.filter((row) => row.source === 'receipt' && !row.supplierInvoiceNo).length;
  const legacyOrders = rows.filter((row) => row.source === 'purchase-order').length;

  // A report of deliveries with no bill, not stored records: no Date modified.
  const columns = useMemo<ColumnDef<UnbilledReceipt>[]>(
    () => ([
      {
        id: 'code',
        header: 'Document',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground tabular-nums">{row.code}</div>
            <div className="text-[11px] text-muted-foreground">
              {row.source === 'receipt' ? 'Goods receipt' : 'Purchase order (no receipt)'}
            </div>
          </>
        ),
      },
      {
        id: 'receivedOn',
        header: 'Received',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.receivedOn),
      },
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: row } }) => row.supplierName,
      },
      {
        id: 'supplierInvoiceNo',
        header: 'Invoice no.',
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.supplierInvoiceNo ?? <span className="text-danger-emphasis text-xs font-bold">none recorded</span>,
      },
      {
        id: 'value',
        header: 'Value',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.value),
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          canPurchase ? (
            <button type="button" onClick={() => setBilling(row)} className={smallButtonClass.secondary}>
              <FileText className="w-3.5 h-3.5" /> Record bill
            </button>
          ) : null,
      },
      // Recording a bill needs purchase; without it the column would be empty.
    ] as ColumnDef<UnbilledReceipt>[]).filter((column) => canPurchase || column.id !== 'actions'),
    [canPurchase],
  );

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile label="Unbilled deliveries" value={report ? count(rows.length) : '—'} tone="warning" hint="In stock, not in payables" />
        <KpiTile label="Indicative value" value={report ? moneyWhole(report.totalValue) : '—'} hint="Not on one basis — see below" />
        <KpiTile
          label="No invoice number"
          value={report ? count(noInvoiceNo) : '—'}
          tone={noInvoiceNo > 0 ? 'danger' : 'foreground'}
          hint="Cannot be matched to any bill"
        />
        <KpiTile label="Older orders, no receipt" value={report ? count(legacyOrders) : '—'} hint="Received before the GRN register" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={term}
          onSearchChange={setTerm}
          searchPlaceholder="GRN / PO number, supplier or invoice number…"
          isFiltered={term.trim() !== ''}
          onReset={() => setTerm('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => `${row.source}:${row.id}`}
          loading={isLoading}
          noun="deliveries"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as UnbilledSortColumn)}
          emptyState={
            error ? (
              <ListError error={error} onRetry={() => void load()} />
            ) : term.trim() ? (
              'Nothing matches that search.'
            ) : (
              'Every delivery taken in has a supplier bill against it.'
            )
          }
        />
      </div>

      {report?.note && <Notice tone={rows.length ? 'warning' : 'success'}>{report.note}</Notice>}

      {billing && (
        <BillForm
          suppliers={suppliers}
          initial={billing}
          onClose={() => setBilling(null)}
          onSaved={() => {
            setBilling(null);
            void load();
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Rate variance
// ---------------------------------------------------------------------------

type RateSortColumn = 'medicineName' | 'bestRate' | 'worstRate' | 'spread' | 'spreadPercent';

const RATE_SORT_DIRECTIONS: SortDirections<RateSortColumn> = {
  medicineName: 'ASC',
  bestRate: 'DESC',
  worstRate: 'DESC',
  spread: 'DESC',
  spreadPercent: 'DESC',
};

const RATE_SORT_VALUE: Record<RateSortColumn, (row: RateVarianceRow) => string | number> = {
  medicineName: (row) => row.medicineName,
  bestRate: (row) => row.bestRate,
  worstRate: (row) => row.worstRate,
  spread: (row) => row.spread,
  spreadPercent: (row) => row.spreadPercent,
};

/** A computed report with no Date modified: widest spread first, remembered per browser. */
const RATE_DEFAULT_SORT: TableSort<RateSortColumn> = { column: 'spreadPercent', direction: 'DESC' };

function RateVarianceSection() {
  const [rows, setRows] = useState<RateVarianceRow[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [term, setTerm] = useState('');
  const [sort, setSort] = usePersistentSort('purchase.checking.rates', RATE_DEFAULT_SORT, RATE_SORT_DIRECTIONS);
  const onSort = (column: RateSortColumn) => setSort((current) => toggleSort(current, column, RATE_SORT_DIRECTIONS));

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setRows(await purchaseDocsApi.rateVariance());
    } catch (caught) {
      setRows(null);
      setError(errorText(caught, 'Rate variance could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useDebouncedLoadEffect(load, [load], 0);

  const shown = useMemo(() => {
    const needle = term.trim().toLowerCase();
    const filtered = (rows ?? []).filter(
      (row) =>
        !needle ||
        row.medicineName.toLowerCase().includes(needle) ||
        row.suppliers.some((supplier) => supplier.supplierName.toLowerCase().includes(needle)),
    );
    return sortRows(filtered, RATE_SORT_VALUE[sort.column], sort.direction);
  }, [rows, term, sort]);
  const paged = usePagedRows(shown, `${term.trim()}|${sort.column}|${sort.direction}`);

  const all = rows ?? [];
  const wide = all.filter((row) => row.spreadPercent > 10);
  // The API lists only items bought from two or more suppliers at different
  // rates, already widest first.
  const widest = all.reduce<RateVarianceRow | null>(
    (best, row) => (!best || row.spreadPercent > best.spreadPercent ? row : best),
    null,
  );
  const supplierCount = new Set(all.flatMap((row) => row.suppliers.map((supplier) => supplier.supplierId))).size;

  // An aggregate per item, not a stored record: no Date modified. Each
  // supplier's last rate, date and quantity used to open under the row; they
  // now open on the Suppliers count.
  const columns = useMemo<ColumnDef<RateVarianceRow>[]>(
    () => [
      {
        id: 'medicineName',
        header: 'Item',
        enableSorting: true,
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName,
      },
      {
        id: 'bestRate',
        header: 'Best rate',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-success-emphasis font-semibold">{money(row.bestRate)}</div>
            <div className="text-[11px] text-muted-foreground">{row.bestSupplierName}</div>
          </>
        ),
      },
      {
        id: 'worstRate',
        header: 'Highest rate',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground">{money(row.worstRate)}</div>
            <div className="text-[11px] text-muted-foreground">{row.worstSupplierName}</div>
          </>
        ),
      },
      {
        id: 'spread',
        header: 'Spread',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.spread),
      },
      {
        id: 'spreadPercent',
        header: 'Spread %',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => (
          <span
            className={
              row.spreadPercent > 10
                ? 'text-danger-emphasis'
                : row.spreadPercent > RATE_TOLERANCE_PERCENT
                  ? 'text-warning-emphasis'
                  : 'text-muted-foreground'
            }
          >
            {percent(row.spreadPercent)}
          </span>
        ),
      },
      {
        id: 'suppliers',
        header: 'Suppliers',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <HoverInfo
            width={340}
            content={
              <>
                <div className="mb-1 font-semibold text-foreground">{row.medicineName}</div>
                <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 gap-y-0.5 tabular-nums">
                  <span className="text-muted-foreground">Supplier</span>
                  <span className="text-right text-muted-foreground">Last rate</span>
                  <span className="text-right text-muted-foreground">Last bought</span>
                  <span className="text-right text-muted-foreground">Qty</span>
                  {row.suppliers.map((supplier) => (
                    <React.Fragment key={supplier.supplierId}>
                      <span className="truncate text-foreground">{supplier.supplierName}</span>
                      <span className="text-right text-foreground">{money(supplier.lastRate)}</span>
                      <span className="text-right text-muted-foreground">{formatDate(supplier.lastPurchasedOn)}</span>
                      <span className="text-right text-muted-foreground">{showPackQty(supplier.quantityPurchased, {
                          unitsPerPack: row.unitsPerPurchaseUnit,
                          packLabel: row.purchaseUnitLabel,
                          unitLabel: row.salesUnitLabel,
                        })}</span>
                    </React.Fragment>
                  ))}
                </div>
              </>
            }
          >
            {count(row.suppliers.length)}
          </HoverInfo>
        ),
      },
    ],
    [],
  );

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile label="Items with a rate spread" value={rows ? count(all.length) : '—'} hint="Bought from 2+ suppliers" />
        <KpiTile
          label="Spread over 10%"
          value={rows ? count(wide.length) : '—'}
          tone={wide.length > 0 ? 'warning' : 'foreground'}
          hint="Worth a conversation"
        />
        <KpiTile
          label="Widest spread"
          value={widest ? percent(widest.spreadPercent) : '—'}
          tone={widest ? 'danger' : 'foreground'}
          hint={widest?.medicineName}
        />
        <KpiTile label="Suppliers compared" value={rows ? count(supplierCount) : '—'} tone="info" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={term}
          onSearchChange={setTerm}
          searchPlaceholder="Item or supplier…"
          isFiltered={term.trim() !== ''}
          onReset={() => setTerm('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.medicineId}
          loading={isLoading}
          noun="items"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as RateSortColumn)}
          stickyLastColumn={false}
          emptyState={
            error ? (
              <ListError error={error} onRetry={() => void load()} />
            ) : term.trim() ? (
              'Nothing matches that search.'
            ) : (
              'No ordered items to compare yet.'
            )
          }
        />
      </div>

      <Notice tone="muted">
        Rates are the order-line rates on every order past draft, cancelled ones included, per purchase unit —
        the rates agreed on the orders. A different rate charged at receiving stays on the goods receipt; the
        Three-way match compares the two.
      </Notice>
    </>
  );
}

// ---------------------------------------------------------------------------
// Order vs receipts
// ---------------------------------------------------------------------------

const QTY_CHECK_LABEL: Record<QtyCheck, { label: string; tone: string }> = {
  'not-received': { label: 'Nothing received', tone: 'text-danger-emphasis' },
  short: { label: 'Short', tone: 'text-warning-emphasis' },
  complete: { label: 'Complete', tone: 'text-success-emphasis' },
  over: { label: 'Over-received', tone: 'text-danger-emphasis' },
  'not-ordered': { label: 'Not on the order', tone: 'text-danger-emphasis' },
};

type OrderCheckRow = PoGrnCheck['rows'][number];

function OrderCheckSection({ orderId, onPick }: { orderId: string | null; onPick: (orderId: string) => void }) {
  const [term, setTerm] = useState('');
  const [options, setOptions] = useState<PurchaseOrder[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [check, setCheck] = useState<PoGrnCheck | null>(null);
  const [receiptCodes, setReceiptCodes] = useState<string[]>([]);
  // What each item's quantities count, from the order and its receipts.
  const [unitsById, setUnitsById] = useState<Map<string, QtyUnits>>(new Map());
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Orders that could have receipts: anything past draft, newest first.
  const loadOptions = useCallback(async () => {
    setIsSearching(true);
    try {
      const page = await purchaseDocsApi.listPurchaseOrders(
        purchaseOrderQuery({ search: term, limit: 50, sortBy: 'orderDate:DESC' }),
      );
      setOptions(page.data);
    } catch {
      setOptions([]);
    } finally {
      setIsSearching(false);
    }
  }, [term]);

  useDebouncedLoadEffect(loadOptions, [loadOptions], 300);

  const runCheck = useCallback(async () => {
    if (!orderId) {
      setOrder(null);
      setCheck(null);
      setReceiptCodes([]);
      return;
    }
    setIsChecking(true);
    setError(null);
    try {
      const nextOrder = await purchaseDocsApi.getPurchaseOrder(orderId);
      // The register has no order filter; its search matches the PO code,
      // and the rows are then held to this order exactly.
      const register = await purchaseDocsApi.listGoodsReceipts({ search: nextOrder.code, limit: 1000 });
      const mine = receiptsForOrder(register.rows, nextOrder.id);
      const details = await Promise.all(mine.map((row) => purchaseDocsApi.getGoodsReceipt(row.id)));
      setOrder(nextOrder);
      setReceiptCodes(mine.map((row) => row.code));
      setCheck(comparePurchaseOrderWithReceipts(nextOrder, details));
      const units = new Map<string, QtyUnits>();
      for (const line of [...details.flatMap((detail) => detail.items ?? []), ...(nextOrder.items ?? [])]) {
        units.set(line.medicineId, {
          unitsPerPack: line.unitsPerPurchaseUnit,
          packLabel: line.purchaseUnitLabel,
          unitLabel: line.salesUnitLabel,
        });
      }
      setUnitsById(units);
    } catch (caught) {
      setOrder(null);
      setCheck(null);
      setError(errorText(caught, 'The order could not be checked.'));
    } finally {
      setIsChecking(false);
    }
  }, [orderId]);

  useDebouncedLoadEffect(runCheck, [runCheck], 0);

  const pickable = useMemo(() => {
    // The order being checked stays selectable even when the search hides it.
    if (order && !options.some((option) => option.id === order.id)) return [order, ...options];
    return options;
  }, [options, order]);

  // One order's lines against its receipts, worked out here: no Date modified.
  const columns = useMemo<ColumnDef<OrderCheckRow>[]>(() => {
    const unitsOf = (row: OrderCheckRow): QtyUnits => unitsById.get(row.medicineId) ?? { packLabel: row.unitLabel };
    return [
      {
        id: 'medicineName',
        header: 'Item',
        meta: { className: 'align-top font-medium text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName,
      },
      {
        id: 'orderedQty',
        header: 'Ordered',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => showPackQty(row.orderedQty, unitsOf(row)),
      },
      {
        id: 'orderReceivedQty',
        header: 'Received (order)',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => showPackQty(row.orderReceivedQty, unitsOf(row)),
      },
      {
        id: 'receiptQty',
        header: 'Received (GRNs)',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <span className={row.registerGap ? 'text-danger-emphasis font-bold' : ''}>
            {showPackQty(row.receiptQty, unitsOf(row))}
            {row.receiptFreeQty > 0 && <span className="text-success-emphasis"> +{showPackQty(row.receiptFreeQty, unitsOf(row))} free</span>}
          </span>
        ),
      },
      {
        id: 'orderRate',
        header: 'Order rate',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (row.orderedQty ? money(row.orderRate) : '—'),
      },
      {
        id: 'receiptRate',
        header: 'GRN rate',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <div className={row.rateFlag ? 'text-danger-emphasis font-bold' : ''}>
            {row.receiptRate === null ? '—' : money(row.receiptRate)}
            {row.rateDiffPercent !== null && row.rateDiffPercent !== 0 && (
              <div className="text-[11px]">
                {row.rateDiffPercent > 0 ? '+' : ''}
                {percent(row.rateDiffPercent)}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'batches',
        header: 'Batches',
        meta: { className: 'align-top text-xs text-muted-foreground tabular-nums', wrap: true },
        cell: ({ row: { original: row } }) => (row.batches.length ? row.batches.join(', ') : '—'),
      },
      {
        id: 'check',
        header: 'Check',
        meta: { className: 'align-top text-xs', wrap: true },
        cell: ({ row: { original: row } }) => {
          const qty = QTY_CHECK_LABEL[row.qtyCheck];
          return (
            <>
              <span className={`font-bold ${qty.tone}`}>{qty.label}</span>
              {row.registerGap && (
                <span className="flex items-center gap-1 text-danger-emphasis mt-0.5">
                  <AlertTriangle className="w-3 h-3" /> Receipts do not add up to the order
                </span>
              )}
              {row.rateFlag && <span className="block text-danger-emphasis mt-0.5">Rate differs from order</span>}
            </>
          );
        },
      },
    ];
  }, [unitsById]);

  return (
    <>
      <FilterBar>
        <FilterField label="Find an order" className="w-64">
          <span className="relative block">
            <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="PO number"
              aria-label="Search purchase orders"
              className={`${inputClass} pl-9`}
            />
          </span>
        </FilterField>
        <FilterField label="Purchase order" className="flex-1 min-w-64">
          <SelectBox value={orderId ?? ''} onChange={onPick} aria-label="Order to check">
            <option value="">{isSearching ? 'Searching…' : 'Pick an order to check'}</option>
            {pickable.map((option) => (
              <option key={option.id} value={option.id}>
                {option.code} · {option.supplierName} · {formatDate(option.orderDate)} · {option.status}
              </option>
            ))}
          </SelectBox>
        </FilterField>
      </FilterBar>

      {!orderId && !isChecking && (
        <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center text-xs text-muted-foreground">
          Pick an order to compare what was ordered with what the goods receipts say arrived.
        </div>
      )}

      {order && check && !isChecking && (
        <>
          <div className="glass-panel p-4 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-3 text-xs">
            <span className="font-bold text-foreground text-sm">{order.code}</span>
            <StatusBadge status={order.status} />
            <span className="text-muted-foreground">
              {order.supplierName} · ordered {formatDate(order.orderDate)}
            </span>
            <span className="text-muted-foreground">
              Receipts: {receiptCodes.length ? receiptCodes.join(', ') : 'none written'}
            </span>
            <Link href="/purchase/orders" className={`${smallButtonClass.secondary} ml-auto`}>
              Open orders
            </Link>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiTile
              label="Ordered / received value"
              value={`${moneyWhole(check.summary.orderedValue)} / ${moneyWhole(check.summary.receivedValue)}`}
              hint="Before tax; received at receipt rates"
            />
            <KpiTile
              label="Short or not received"
              value={count(check.summary.shortLines)}
              tone={check.summary.shortLines ? 'warning' : 'success'}
              hint={`of ${count(check.summary.lineCount)} items`}
            />
            <KpiTile
              label={`Rate off by more than ${RATE_TOLERANCE_PERCENT}%`}
              value={count(check.summary.rateFlags)}
              tone={check.summary.rateFlags ? 'danger' : 'success'}
            />
            <KpiTile
              label="Order and receipts disagree"
              value={count(check.summary.registerGaps + check.summary.overLines)}
              tone={check.summary.registerGaps + check.summary.overLines ? 'danger' : 'success'}
              hint="Quantity gaps, over-receipts, extra items"
            />
          </div>
        </>
      )}

      {/* The check of the picked order; its Refresh re-checks against the latest receipts. */}
      {orderId && (
        <div className="space-y-3">
          <DataTableToolbar onRefresh={() => void runCheck()} isRefreshing={isChecking} />
          <DataTable
            columns={columns}
            data={error || isChecking ? [] : (check?.rows ?? [])}
            getRowId={(row) => row.medicineId}
            loading={isChecking || (!check && !error)}
            loadingText="Reading the order and its receipts…"
            noun="items"
            stickyLastColumn={false}
            emptyState={
              error ? <ListError error={error} onRetry={() => void runCheck()} /> : 'The order has no lines.'
            }
          />
        </div>
      )}

      {order && check && !isChecking && (
        <Notice tone="muted">
          &ldquo;Received (order)&rdquo; is what the order line says arrived — the figure stock moved by.
          &ldquo;Received (GRNs)&rdquo; is what the goods receipts add up to; a delivery taken before receipts were
          written as documents moved the first and not the second. The order rate is the rate agreed on the
          order; receiving at a different rate records it on the receipt and leaves the order line as it was.
          Supplier bills are matched in the Three-way match view.
        </Notice>
      )}
    </>
  );
}

// `?po=` opens straight on one order's check (linked from the order and GRN
// screens); reading it needs a Suspense boundary above the screen.
export default function PurchaseCheckingPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading purchase checking…</div>}>
      <PurchaseCheckingScreen />
    </Suspense>
  );
}
