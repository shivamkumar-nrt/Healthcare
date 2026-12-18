'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ClipboardList,
  Download,
  Eye,
  Loader2,
  PackageCheck,
  Pencil,
  Plus,
  Truck,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, type Medicine, type PurchaseOrder, type PurchaseOrderItem } from '@/lib/pharmacyApi';
import { PURCHASE_ORDER_STATUSES, purchaseDocsApi } from '@/lib/api/purchaseApi';
import {
  OPEN_ORDERS,
  canEditPurchaseOrder,
  canReceivePurchaseOrder,
  pendingQty,
  purchaseOrderActions,
  purchaseOrderQuery,
  type StatusAction,
} from '@/lib/purchaseDocs';
import { count, countOf, formatDate, money, moneyWhole, sharedUnit, showPackQty, unitWord, type QtyUnits } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Modal, buttonClass, smallButtonClass } from '@/components/ui/form';
import { OrderForm } from './OrderForm';
import { ReceiveForm } from './ReceiveForm';
import {
  KpiTile,
  PageHeader,
  StatusBadge,
  errorText,
  useSupplierOptions,
} from './purchaseParts';
import { ListError, ToolbarDateRange, supplierFilterOptions } from '../_listParts';

/** What an order line's quantities count: its pack and the loose unit in it. */
function itemUnits(item: PurchaseOrderItem): QtyUnits {
  return { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel };
}

/**
 * The API returns `updatedAt` on every order (`toPurchaseOrderResponse`); the
 * shared `PurchaseOrder` type does not declare it yet.
 */
type OrderRow = PurchaseOrder & { updatedAt?: string };

/** The columns `PHARMACY_PURCHASE_ORDER_PAGINATION_CONFIG` declares sortable and this table shows. */
type OrderSortColumn = 'code' | 'orderDate' | 'expectedDelivery' | 'status' | 'totalAmount' | 'updatedAt';

const ORDER_SORT_DIRECTIONS: SortDirections<OrderSortColumn> = {
  code: 'DESC',
  orderDate: 'DESC',
  expectedDelivery: 'ASC',
  status: 'ASC',
  totalAmount: 'DESC',
  updatedAt: 'DESC',
};

/** Last changed first, like every list; the choice is remembered per browser. */
const DEFAULT_SORT: TableSort<OrderSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: OPEN_ORDERS, label: 'Still expected' },
  ...PURCHASE_ORDER_STATUSES.map((value) => ({ value, label: value })),
];

/** The statuses counted on the tiles, each a click to filter by. */
const TILE_STATUSES = ['Draft', 'Ordered', 'Partially Received'] as const;

/**
 * Purchase orders: what has been asked of suppliers, and what of it has come.
 *
 * Paged, sorted and filtered on the server. An order is drafted, marked as
 * ordered when it goes out, and received against — in one delivery or
 * several — which books the batches in and writes a goods receipt. Orders
 * and receipts are clinic-wide documents; the receiving warehouse is chosen
 * per delivery.
 *
 * Everything here is `tenant:pharmacy.inventory:purchase`
 * (pharmacy.controller.ts, `purchase-orders*`), which the app calls
 * CAN_EDIT_PURCHASE_PTR.
 */
function PurchaseOrdersScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const searchParams = useSearchParams();
  const router = useRouter();

  const suppliers = useSupplierOptions(canPurchase);

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState(() => {
    const wanted = searchParams.get('status') ?? '';
    return wanted === OPEN_ORDERS || (PURCHASE_ORDER_STATUSES as readonly string[]).includes(wanted) ? wanted : '';
  });
  const [supplierId, setSupplierId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sort, setSort] = usePersistentSort('purchase.orders', DEFAULT_SORT, ORDER_SORT_DIRECTIONS);

  const [rows, setRows] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tileCounts, setTileCounts] = useState<Record<string, number> | null>(null);

  const [viewing, setViewing] = useState<PurchaseOrder | null>(null);
  const [editing, setEditing] = useState<PurchaseOrder | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // The item an "Order now" on the item list sent here to be ordered.
  const [orderingMedicine, setOrderingMedicine] = useState<Medicine | null>(null);
  const [receiving, setReceiving] = useState<PurchaseOrder | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const filterKey = [search.trim(), status, supplierId, dateFrom, dateTo, sortParam(sort)].join('|');
  const { page, pageSize, setPage, setPageSize } = usePageState(filterKey);

  const load = useCallback(async () => {
    if (!canPurchase) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const result = await purchaseDocsApi.listPurchaseOrders(
        purchaseOrderQuery({
          search,
          status,
          supplierId,
          dateFrom,
          dateTo,
          page,
          limit: pageSize,
          sortBy: sortParam(sort),
        }),
      );
      // A status change emptied the last page: step back to one with rows.
      const lastPage = pageCount(result.meta.totalItems, pageSize);
      if (result.data.length === 0 && page > lastPage) {
        setPage(lastPage);
        return;
      }
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (caught) {
      setRows([]);
      setTotal(0);
      setError(errorText(caught, 'Purchase orders could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canPurchase, search, status, supplierId, dateFrom, dateTo, page, pageSize, sort, setPage]);

  useDebouncedLoadEffect(load, [load], 300);

  // "Order now" from the item list: /purchase/orders?medicine=<id> opens a
  // new order already holding that item. The link is cleared once read, so a
  // refresh or Back does not open a second one.
  const orderNowId = searchParams.get('medicine');
  const handledOrderNow = useRef<string | null>(null);
  useEffect(() => {
    if (!canPurchase || !orderNowId || handledOrderNow.current === orderNowId) return;
    handledOrderNow.current = orderNowId;
    router.replace('/purchase/orders');
    inventoryApi
      .getMedicine(orderNowId)
      .then((medicine) => {
        setEditing(null);
        setOrderingMedicine(medicine);
        setIsCreating(true);
      })
      .catch(() => toast.error('That item could not be loaded to order. Start the order with New order.'));
  }, [canPurchase, orderNowId, router, toast]);

  // One count per tile: a page of one row whose meta says how many there are.
  const loadCounts = useCallback(async () => {
    if (!canPurchase) return;
    const counts = await Promise.all(
      TILE_STATUSES.map((tileStatus) =>
        purchaseDocsApi
          .listPurchaseOrders(purchaseOrderQuery({ status: tileStatus, limit: 1 }))
          .then((result) => result.meta.totalItems)
          .catch(() => null),
      ),
    );
    setTileCounts(
      Object.fromEntries(TILE_STATUSES.map((tileStatus, index) => [tileStatus, counts[index] ?? 0])),
    );
  }, [canPurchase]);

  useDebouncedLoadEffect(loadCounts, [loadCounts], 0);

  const reload = async () => {
    await Promise.all([load(), loadCounts()]);
  };

  const sortBy = (column: string) =>
    setSort((current) => toggleSort(current, column as OrderSortColumn, ORDER_SORT_DIRECTIONS));

  // The list carries the lines too, but a row opened for an action is read
  // fresh: somebody else may have received against it since the page loaded.
  const openFresh = useCallback(
    async (row: PurchaseOrder, then: (order: PurchaseOrder) => void) => {
      setOpeningId(row.id);
      try {
        then(await purchaseDocsApi.getPurchaseOrder(row.id));
      } catch (caught) {
        toast.error(errorText(caught, `${row.code} could not be opened.`));
      } finally {
        setOpeningId(null);
      }
    },
    [toast],
  );

  const changeStatus = async (order: PurchaseOrder, action: StatusAction) => {
    if (action.confirm && !window.confirm(action.confirm)) return;
    const saved = await toast.run(() => purchaseDocsApi.setPurchaseOrderStatus(order.id, action.status), {
      success: `${order.code} is now ${action.status.toLowerCase()}.`,
      failure: 'The status was not changed.',
    });
    if (saved) {
      setViewing(saved);
      await reload();
    }
  };

  const exportCsv = async () => {
    setIsExporting(true);
    // Every order the filters on screen match (not just this page), in the table's order.
    const exportQuery = purchaseOrderQuery({ search, status, supplierId, dateFrom, dateTo, sortBy: sortParam(sort) });
    await toast.run(() => purchaseDocsApi.exportPurchaseOrders(exportQuery), {
      success: (name) => `Exported ${name}.`,
      failure: 'Export failed.',
    });
    setIsExporting(false);
  };

  const hasFilters = Boolean(search.trim() || status || supplierId || dateFrom || dateTo);
  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setSupplierId('');
    setDateFrom('');
    setDateTo('');
  };

  const supplierOptions = useMemo(() => supplierFilterOptions(suppliers), [suppliers]);

  const columns = useMemo<ColumnDef<OrderRow>[]>(
    () => [
      {
        id: 'code',
        header: 'PO',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <button
              type="button"
              onClick={() => void openFresh(row, setViewing)}
              className="font-semibold text-foreground hover:text-primary-emphasis tabular-nums"
            >
              {row.code}
            </button>
            <div className="text-[11px] text-muted-foreground">
              {count(row.items.length)} item{row.items.length === 1 ? '' : 's'}
            </div>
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
        id: 'orderDate',
        header: 'Ordered',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.orderDate),
      },
      {
        id: 'expectedDelivery',
        header: 'Expected',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.expectedDelivery),
      },
      {
        id: 'received',
        header: 'Received',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => {
          const ordered = row.items.reduce((sum, item) => sum + Number(item.qty), 0);
          const received = row.items.reduce((sum, item) => sum + Number(item.receivedQty), 0);
          // Order lines are in packs; the shared one names the total.
          return `${count(received)} / ${countOf(ordered, sharedUnit(row.items.map((item) => item.purchaseUnitLabel), 'pack'))}`;
        },
      },
      {
        id: 'totalAmount',
        header: 'Total',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.totalAmount),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => <StatusBadge status={row.status} />,
      },
      dateModifiedColumn<OrderRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          openingId === row.id ? (
            <Loader2 className="inline w-4 h-4 animate-spin text-muted-foreground" />
          ) : (
            <RowActions
              label={`Actions for ${row.code}`}
              actions={[
                { label: 'Open', icon: Eye, onSelect: () => void openFresh(row, setViewing) },
                {
                  label: 'Edit',
                  icon: Pencil,
                  disabled: !canEditPurchaseOrder(row.status),
                  title: canEditPurchaseOrder(row.status) ? 'Edit' : 'Only a draft or ordered PO can be edited',
                  onSelect: () => void openFresh(row, setEditing),
                },
                {
                  label: 'Receive',
                  icon: PackageCheck,
                  disabled: !canReceivePurchaseOrder(row.status),
                  title: canReceivePurchaseOrder(row.status)
                    ? 'Receive goods'
                    : `A ${row.status.toLowerCase()} order cannot be received`,
                  onSelect: () => void openFresh(row, setReceiving),
                },
              ]}
            />
          ),
      },
    ],
    [openFresh, openingId],
  );

  if (!canPurchase) {
    return (
      <PermissionNote>
        {permissionHelp('open purchase orders', currentUser?.role, ['tenant:pharmacy.inventory:purchase'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ClipboardList}
        title="Purchase orders"
        subtitle="What has been ordered from each supplier, what has arrived, and what is still to come."
        actions={
          <>
            <button
              type="button"
              onClick={() => void exportCsv()}
              disabled={isExporting}
              title="CSV of up to 100 orders, matching the search box. The other filters are not applied by the export."
              className={buttonClass.secondary}
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Export CSV
            </button>
            <Link href="/reorder" className={buttonClass.secondary}>
              <Truck className="w-4 h-4" /> From reorder list
            </Link>
            <button type="button" onClick={() => setIsCreating(true)} className={buttonClass.primary}>
              <Plus className="w-4 h-4 stroke-[2.5]" /> New order
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Drafts"
          value={tileCounts ? count(tileCounts.Draft) : '—'}
          hint="Not yet sent to the supplier"
          onClick={() => setStatus((current) => (current === 'Draft' ? '' : 'Draft'))}
          active={status === 'Draft'}
        />
        <KpiTile
          label="Ordered"
          value={tileCounts ? count(tileCounts.Ordered) : '—'}
          hint="Waiting for delivery"
          tone="info"
          onClick={() => setStatus((current) => (current === 'Ordered' ? '' : 'Ordered'))}
          active={status === 'Ordered'}
        />
        <KpiTile
          label="Part-received"
          value={tileCounts ? count(tileCounts['Partially Received']) : '—'}
          hint="Some lines still pending"
          tone="warning"
          onClick={() =>
            setStatus((current) => (current === 'Partially Received' ? '' : 'Partially Received'))
          }
          active={status === 'Partially Received'}
        />
        <KpiTile
          label="Matching the filters"
          value={count(total)}
          hint={hasFilters ? 'orders in this view' : 'orders in all'}
          tone="primary"
        />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="PO number or notes…"
          filters={
            <>
              <DataTableFilter
                label="Status"
                value={status}
                onChange={setStatus}
                options={STATUS_OPTIONS}
                className="w-full sm:w-48"
              />
              <DataTableFilter
                label="Supplier"
                value={supplierId}
                onChange={setSupplierId}
                options={supplierOptions}
                className="w-full sm:w-56"
              />
              <ToolbarDateRange from={dateFrom} to={dateTo} onFrom={setDateFrom} onTo={setDateTo} />
            </>
          }
          isFiltered={hasFilters}
          onReset={resetFilters}
          onRefresh={() => void reload()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : rows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="orders"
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
              'No purchase order matches these filters.'
            ) : (
              'No purchase orders yet. Start one with New order.'
            )
          }
        />
      </div>

      {viewing && (
        <OrderDetail
          order={viewing}
          onClose={() => setViewing(null)}
          onStatus={(action) => void changeStatus(viewing, action)}
          onEdit={() => {
            setEditing(viewing);
            setViewing(null);
          }}
          onReceive={() => {
            setReceiving(viewing);
            setViewing(null);
          }}
        />
      )}

      {(isCreating || editing) && (
        <OrderForm
          order={editing}
          suppliers={suppliers}
          initialMedicine={editing ? null : orderingMedicine}
          onClose={() => {
            setIsCreating(false);
            setEditing(null);
            setOrderingMedicine(null);
          }}
          onSaved={(saved) => {
            setIsCreating(false);
            setEditing(null);
            setOrderingMedicine(null);
            setViewing(saved);
            void reload();
          }}
        />
      )}

      {receiving && (
        <ReceiveForm
          order={receiving}
          onClose={() => setReceiving(null)}
          onReceived={() => {
            setReceiving(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}

/** One order in full: its lines, what has arrived, and what can be done next. */
function OrderDetail({
  order,
  onClose,
  onStatus,
  onEdit,
  onReceive,
}: {
  order: PurchaseOrder;
  onClose: () => void;
  onStatus: (action: StatusAction) => void;
  onEdit: () => void;
  onReceive: () => void;
}) {
  const actions = purchaseOrderActions(order.status);
  // Free goods sat only in the notes; a column shows them, and how many have
  // arrived, on orders that carry any.
  const hasFreeGoods = order.items.some((item) => Number(item.freeQty ?? 0) > 0);
  const columns = hasFreeGoods ? 8 : 7;
  return (
    <Modal
      title={order.code}
      description={`${order.supplierName || 'Supplier'} · order date ${formatDate(order.orderDate)}${
        order.expectedDelivery ? ` · expected ${formatDate(order.expectedDelivery)}` : ''
      }${order.receivedDate ? ` · last received ${formatDate(order.receivedDate)}` : ''}`}
      icon={ClipboardList}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <Link href={`/purchase/checking?po=${order.id}`} className={`${smallButtonClass.secondary} mr-auto`}>
            Check against receipts
          </Link>
          {actions.map((action) => (
            <button
              key={action.status}
              type="button"
              onClick={() => onStatus(action)}
              className={
                action.tone === 'danger' ? `${buttonClass.ghost} text-danger-emphasis!` : buttonClass.secondary
              }
            >
              {action.label}
            </button>
          ))}
          {canEditPurchaseOrder(order.status) && (
            <button type="button" onClick={onEdit} className={buttonClass.secondary}>
              <Pencil className="w-4 h-4" /> Edit
            </button>
          )}
          {canReceivePurchaseOrder(order.status) && (
            <button type="button" onClick={onReceive} className={buttonClass.primary}>
              <PackageCheck className="w-4 h-4" /> Receive
            </button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={order.status} />
          <span className="text-xs text-muted-foreground tabular-nums">
            {count(order.items.length)} item{order.items.length === 1 ? '' : 's'} ·{' '}
            <span className="font-bold text-foreground">Total {moneyWhole(order.totalAmount)}</span>
          </span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-right px-3 py-2 font-medium">Ordered</th>
                {hasFreeGoods && <th className="text-right px-3 py-2 font-medium">Free</th>}
                <th className="text-right px-3 py-2 font-medium">Received</th>
                <th className="text-right px-3 py-2 font-medium">Pending</th>
                <th className="text-right px-3 py-2 font-medium">Rate</th>
                <th className="text-right px-3 py-2 font-medium">GST %</th>
                <th className="text-right px-3 py-2 font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr key={item.id} className="border-t border-border">
                  <td className="px-3 py-2 font-medium text-foreground">{item.medicineName}</td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {showPackQty(item.qty, itemUnits(item))}
                  </td>
                  {hasFreeGoods && (
                    <td className="px-3 py-2 text-right tabular-nums">
                      {Number(item.freeQty ?? 0) > 0 ? (
                        <>
                          {showPackQty(Number(item.freeQty ?? 0), itemUnits(item))}
                          <span className="block text-[11px] text-muted-foreground">
                            {showPackQty(item.receivedFreeQty ?? 0, itemUnits(item))} in
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {showPackQty(item.receivedQty, itemUnits(item))}
                  </td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${pendingQty(item) > 0 ? 'text-warning-emphasis font-bold' : 'text-muted-foreground'}`}
                  >
                    {showPackQty(pendingQty(item), itemUnits(item))}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                    {money(item.unitPrice)}
                    {item.purchaseUnitLabel && (
                      <span className="text-muted-foreground"> / {unitWord(item.purchaseUnitLabel, 1)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{count(item.gstPercent)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(item.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-border bg-muted/20 text-[13px] tabular-nums">
              <tr>
                <td colSpan={columns - 1} className="px-3 py-1.5 text-right text-muted-foreground">Subtotal</td>
                <td className="px-3 py-1.5 text-right">{money(order.subtotal)}</td>
              </tr>
              <tr>
                <td colSpan={columns - 1} className="px-3 py-1.5 text-right text-muted-foreground">GST</td>
                <td className="px-3 py-1.5 text-right">{money(order.gstAmount)}</td>
              </tr>
              <tr>
                <td colSpan={columns - 1} className="px-3 py-1.5 text-right font-bold text-foreground">Total</td>
                <td className="px-3 py-1.5 text-right font-bold text-foreground">{money(order.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {order.notes && (
          <p className="text-xs text-muted-foreground whitespace-pre-line">
            <span className="font-semibold text-foreground">Notes: </span>
            {order.notes}
          </p>
        )}
      </div>
    </Modal>
  );
}

// `?status=` preselects the filter (the GRN register links "Still expected"),
// and a component reading search params needs a Suspense boundary above it.
export default function PurchaseOrdersPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading purchase orders…</div>}>
      <PurchaseOrdersScreen />
    </Suspense>
  );
}
