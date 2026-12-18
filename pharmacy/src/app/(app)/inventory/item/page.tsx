'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2, Pencil, Pill } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { inventoryApi, type Medicine, type MedicineBatch } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import {
  ledgerQuery,
  MOVEMENT_TYPE_TONE,
  movementTypeLabel,
  wentBelowStock,
  type LedgerFilters,
  type LedgerMovement,
} from '@/lib/inventoryStock';
import { movementDelta, movementLocation } from '@/lib/batchTracking';
import { count, daysAgoIso, expiryTone, formatDate, formatDateTime, money, showQty, unitWord, type QtyUnits } from '@/lib/format';
import { itemStockLine } from '@/lib/itemStock';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows, usePageState } from '@/lib/usePagination';
import { pageCount } from '@/lib/pagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { ItemFormModal } from '@/components/ItemFormModal';
import { buttonClass, inputClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { KpiTile } from '../ledger/stockViewParts';

type Tab = 'timeline' | 'batches' | 'purchases' | 'sales' | 'returns' | 'below';

const TABS: ReadonlyArray<[Tab, string]> = [
  ['timeline', 'Timeline'],
  ['batches', 'Batches'],
  ['purchases', 'Purchases'],
  ['sales', 'Sales'],
  ['returns', 'Returns'],
  ['below', 'Below stock'],
];

/** Each movement tab is the item's ledger narrowed to one kind of movement. */
const TAB_FILTERS: Record<Exclude<Tab, 'batches'>, Pick<LedgerFilters, 'types' | 'referenceTypes' | 'belowStock'>> = {
  timeline: {},
  // Receipts against an order and those booked by hand (direct receipts, opening stock).
  purchases: { types: ['Stock In'], referenceTypes: ['Purchase Order', 'Manual'] },
  sales: { referenceTypes: ['POS Sale', 'Prescription'] },
  // Customers' returns and returns to the supplier.
  returns: { referenceTypes: ['Credit Note', 'POS Return', 'Return', 'Purchase Return'] },
  below: { belowStock: true },
};

const SALE_REFERENCES = ['POS Sale', 'Prescription'];

/**
 * One item's whole story on one screen: what is on the shelf, every batch,
 * and every movement - purchases, sales, returns both ways, and the sales the
 * negative-stock switch let below zero - so nothing has to be looked up across
 * the ledger, the batch register and the bills.
 */
function ItemScreen() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') ?? '';
  const { hasAccess, currentUser } = useRBAC();
  const canStock = hasAccess('CAN_MANAGE_STOCK');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const canEdit = hasAccess('CAN_MANAGE_INVENTORY');

  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [missing, setMissing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [tab, setTab] = useState<Tab>('timeline');
  const [version, setVersion] = useState(0);

  const loadMedicine = useCallback(async () => {
    if (!id) return;
    const found = await inventoryApi.getMedicine(id).catch(() => null);
    setMedicine(found);
    setMissing(!found);
  }, [id]);
  useLoadEffect(loadMedicine, [loadMedicine, version]);

  // The tiles: sold in the last 30 days, and how often stock went below zero.
  const [soldQty, setSoldQty] = useState<number | null>(null);
  const [belowCount, setBelowCount] = useState<number | null>(null);
  // Summed from the batches rather than the item's total, which stops at zero:
  // a batch sold below zero has to show here as the negative it is.
  const [batchStock, setBatchStock] = useState<number | null>(null);
  const loadFigures = useCallback(async () => {
    if (!id || !canStock) return;
    const [sales, below, batches] = await Promise.all([
      inventoryStockApi.ledgerAll(
        ledgerQuery({ medicineId: id, referenceTypes: SALE_REFERENCES, dateFrom: daysAgoIso(30) }),
        20,
      ),
      inventoryStockApi.ledgerPage({ ...ledgerQuery({ medicineId: id, belowStock: true }), limit: 1, page: 1 }),
      inventoryApi.listBatches(id),
    ]);
    setBatchStock(batches.reduce((sum, batch) => sum + (Number(batch.stockQty) || 0), 0));
    setSoldQty(sales.rows.reduce((sum, row) => sum - movementDelta(row), 0));
    setBelowCount(below.meta.totalItems);
  }, [id, canStock]);
  useLoadEffect(loadFigures, [loadFigures, version]);

  if (!canStock) {
    return (
      <PermissionNote>
        {permissionHelp("open an item's history", currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
      </PermissionNote>
    );
  }
  if (!id || missing) {
    return (
      <div className="glass-panel p-8 rounded-2xl text-center text-sm text-muted-foreground space-y-3">
        <p>This item could not be found.</p>
        <Link href="/inventory?view=items" className={buttonClass.secondary}>
          <ArrowLeft className="w-4 h-4" /> Products / Medicines
        </Link>
      </div>
    );
  }
  if (!medicine) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading the item…
      </div>
    );
  }

  const unit = medicine.salesUnitLabel || null;
  const perPack = Math.max(1, Number(medicine.unitsPerPurchaseUnit) || 1);
  const packLabel = perPack > 1 ? medicine.purchaseUnitLabel : '';
  const units: QtyUnits = { unitsPerPack: medicine.unitsPerPurchaseUnit, packLabel: medicine.purchaseUnitLabel, unitLabel: unit };
  const stock = batchStock ?? itemStockLine(medicine, false).total;
  const priceLine = (perUnit: number | undefined) =>
    perUnit === undefined || perUnit === null
      ? '—'
      : perPack > 1 && packLabel
        ? `${money(perUnit * perPack)} / ${unitWord(packLabel, 1)}`
        : `${money(perUnit)} / ${unitWord(unit, 1)}`;

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/inventory?view=items"
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Products / Medicines
          </Link>
          <h1 className="mt-1 text-xl font-bold text-foreground flex items-center gap-2">
            <Pill className="w-5 h-5 text-primary-emphasis" /> {medicine.name}
          </h1>
          <p className="text-xs text-muted-foreground mt-1 tabular-nums">
            {[
              medicine.code,
              medicine.strength,
              medicine.hsnCode ? `HSN ${medicine.hsnCode}` : null,
              medicine.packSize,
              medicine.manufacturer,
            ]
              .filter(Boolean)
              .join(' • ')}
          </p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => setIsEditing(true)} className={buttonClass.secondary}>
            <Pencil className="w-4 h-4" /> Edit
          </button>
        )}
      </div>

      <div className={`grid grid-cols-2 gap-4 ${canSeeCosts ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
        <KpiTile
          label="Stock, all locations"
          tone={stock < 0 ? 'danger' : 'foreground'}
          value={showQty(stock, units)}
        />
        <KpiTile label="MRP" value={priceLine(medicine.mrp)} />
        {canSeeCosts && <KpiTile label="Cost" value={priceLine(medicine.purchasePrice)} />}
        <KpiTile label="Sold, last 30 days" value={soldQty === null ? '…' : showQty(soldQty, units)} />
        <KpiTile
          label="Went below stock"
          tone={belowCount ? 'danger' : 'foreground'}
          value={belowCount === null ? '…' : `${count(belowCount)} time${belowCount === 1 ? '' : 's'}`}
        />
      </div>

      <div
        role="tablist"
        aria-label="Item history"
        className="inline-flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border"
      >
        {TABS.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`h-full px-3 rounded-md text-xs font-bold transition-all ${
              tab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'batches' ? (
        <BatchesTable medicineId={medicine.id} units={units} canSeeCosts={canSeeCosts} version={version} />
      ) : (
        <MovementsTable key={tab} medicineId={medicine.id} units={units} preset={TAB_FILTERS[tab]} version={version} />
      )}

      {isEditing && (
        <ItemFormModal
          record={medicine}
          onClose={() => setIsEditing(false)}
          onSaved={() => {
            setIsEditing(false);
            setVersion((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

/** The item's ledger, narrowed by the tab, newest first, with an optional date range. */
function MovementsTable({
  medicineId,
  units,
  preset,
  version,
}: {
  medicineId: string;
  units: QtyUnits;
  preset: Pick<LedgerFilters, 'types' | 'referenceTypes' | 'belowStock'>;
  version: number;
}) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const query = useMemo(
    () => ledgerQuery({ medicineId, ...preset, dateFrom: dateFrom || undefined, dateTo: dateTo || undefined }),
    [medicineId, preset, dateFrom, dateTo],
  );
  const pageState = usePageState(JSON.stringify(query));
  const { page, pageSize, setPage } = pageState;
  const [rows, setRows] = useState<LedgerMovement[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    const result = await inventoryStockApi.ledgerPage({
      ...query,
      limit: pageSize,
      page,
      sortBy: 'transactionDate:DESC',
    });
    const lastPage = pageCount(result.meta.totalItems, pageSize);
    if (result.data.length === 0 && page > lastPage) {
      setPage(lastPage);
      return;
    }
    setRows(result.data);
    setTotal(result.meta.totalItems);
    setIsLoading(false);
  }, [query, page, pageSize, setPage]);
  useDebouncedLoadEffect(load, [load, version], 200);

  const { unitsPerPack, packLabel, unitLabel } = units;
  const columns = useMemo<ColumnDef<LedgerMovement>[]>(() => {
    // Every row is this item: the pack comes from the item, the ledger sends only the unit.
    const qty = (value: number, label: string | null | undefined) =>
      showQty(value, { unitsPerPack, packLabel, unitLabel: label || unitLabel });
    return [
      {
        id: 'when',
        header: 'When',
        meta: { className: 'text-xs text-muted-foreground tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDateTime(row.transactionDate)}
            <div className="text-[11px]">{row.code}</div>
          </>
        ),
      },
      {
        id: 'type',
        header: 'Type',
        cell: ({ row: { original: row } }) => (
          <span
            className={`font-bold ${
              wentBelowStock(row) ? 'text-danger-emphasis' : (MOVEMENT_TYPE_TONE[row.type] ?? 'text-foreground')
            }`}
          >
            {movementTypeLabel(row)}
          </span>
        ),
      },
      {
        id: 'batch',
        header: 'Batch & location',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold tabular-nums">{row.batchNo ?? '—'}</div>
            <div className="text-muted-foreground">{movementLocation(row)}</div>
          </>
        ),
      },
      {
        id: 'reference',
        header: 'Reference',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground tabular-nums">{row.referenceCode ?? '—'}</div>
            {row.referenceType && <div className="text-muted-foreground">{row.referenceType}</div>}
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: row } }) => {
          const delta = movementDelta(row);
          return (
            <span className={delta < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
              {delta > 0 ? '+' : ''}
              {qty(delta, row.salesUnitLabel)}
            </span>
          );
        },
      },
      {
        id: 'balance',
        header: 'Balance',
        meta: { align: 'right', className: 'tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <>
            <span className={row.newStock < 0 ? 'font-bold text-danger-emphasis' : 'text-foreground'}>
              {qty(row.newStock, row.salesUnitLabel)}
            </span>
            <div className="text-[11px] text-muted-foreground">
              from {qty(row.previousStock, row.salesUnitLabel)}
            </div>
          </>
        ),
      },
    ];
  }, [unitsPerPack, packLabel, unitLabel]);

  return (
    <div className="space-y-3">
      <DataTableToolbar
        filters={
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="From date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
            to
            <input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="To date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
          </div>
        }
        isFiltered={Boolean(dateFrom || dateTo)}
        onReset={() => {
          setDateFrom('');
          setDateTo('');
        }}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        loadingText="Loading movements…"
        noun="movements"
        total={total}
        page={pageState.page}
        pageSize={pageState.pageSize}
        onPageChange={pageState.setPage}
        onPageSizeChange={pageState.setPageSize}
        stickyLastColumn={false}
        emptyState="Nothing of this kind for this item."
      />
    </div>
  );
}

/** Every batch of the item, at every location, earliest expiry first. */
function BatchesTable({
  medicineId,
  units,
  canSeeCosts,
  version,
}: {
  medicineId: string;
  units: QtyUnits;
  canSeeCosts: boolean;
  version: number;
}) {
  const [batches, setBatches] = useState<MedicineBatch[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const load = useCallback(async () => {
    setIsLoading(true);
    const rows = await inventoryApi.listBatches(medicineId);
    setBatches([...rows].sort((a, b) => String(a.expiryDate).localeCompare(String(b.expiryDate))));
    setIsLoading(false);
  }, [medicineId]);
  useLoadEffect(load, [load, version]);
  const paged = usePagedRows(batches, medicineId);

  const columns = useMemo<ColumnDef<MedicineBatch>[]>(
    () => [
      {
        id: 'batch',
        header: 'Batch',
        meta: { className: 'font-bold text-primary-emphasis tabular-nums' },
        cell: ({ row: { original: batch } }) => batch.batchNo,
      },
      {
        id: 'expiry',
        header: 'Expiry',
        meta: { className: 'whitespace-nowrap tabular-nums' },
        cell: ({ row: { original: batch } }) => {
          const tone = expiryTone(Number(batch.daysToExpiry));
          return (
            <>
              {formatDate(batch.expiryDate)}
              <span className={`ml-2 px-1.5 py-px rounded-sm border text-[11px] font-bold ${tone.className}`}>
                {tone.label}
              </span>
            </>
          );
        },
      },
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: batch } }) => batch.supplierName ?? '—',
      },
      {
        id: 'mrp',
        header: 'MRP',
        meta: { align: 'right', className: 'tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: batch } }) => money(batch.mrp),
      },
      ...(canSeeCosts
        ? [
            {
              id: 'cost',
              header: 'Cost',
              meta: { align: 'right', className: 'tabular-nums whitespace-nowrap' },
              cell: ({ row: { original: batch } }) =>
                batch.purchasePrice === undefined ? '—' : money(batch.purchasePrice),
            } satisfies ColumnDef<MedicineBatch>,
          ]
        : []),
      {
        id: 'stock',
        header: 'Stock',
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: batch } }) => (
          <span className={Number(batch.stockQty) < 0 ? 'text-danger-emphasis' : 'text-foreground'}>
            {showQty(batch.stockQty, {
              unitsPerPack: batch.unitsPerPurchaseUnit ?? units.unitsPerPack,
              packLabel: batch.purchaseUnitLabel || units.packLabel,
              unitLabel: batch.salesUnitLabel || units.unitLabel,
            })}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: batch } }) => batch.status,
      },
    ],
    [canSeeCosts, units],
  );

  return (
    <DataTable
      columns={columns}
      data={paged.pageRows}
      getRowId={(batch) => batch.id}
      loading={isLoading}
      loadingText="Loading batches…"
      noun="batches"
      total={paged.total}
      page={paged.page}
      pageSize={paged.pageSize}
      onPageChange={paged.setPage}
      onPageSizeChange={paged.setPageSize}
      stickyLastColumn={false}
      emptyState="No batch of this item has been received."
    />
  );
}

export default function ItemPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the item…</div>}>
      <ItemScreen />
    </Suspense>
  );
}
