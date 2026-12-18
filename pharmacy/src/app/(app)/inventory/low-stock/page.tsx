'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { Layers, Lock, PackageMinus, ShoppingCart } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { inventoryApi, type Medicine, type MedicineSummary, type ReorderSuggestion } from '@/lib/pharmacyApi';
import { stockCareApi } from '@/lib/api/stockCareApi';
import { lowStockLine, lowStockStatusFilter, TONE_BADGE, type LowStockLine, type LowStockView } from '@/lib/stockCare';
import { itemStockLine } from '@/lib/itemStock';
import { count, moneyWhole, showPackQty, showQty, type QtyUnits } from '@/lib/format';

import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Notice, buttonClass } from '@/components/ui/form';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { HoverInfo, InfoRow } from '@/components/ui/HoverInfo';
import { usesInternalSupply } from '@/lib/stockSupplyMode';
import { supplyApi } from '@/lib/api/supplyApi';
import { useToast } from '@/lib/toast';

/** Only columns `PHARMACY_MEDICINE_PAGINATION_CONFIG` declares sortable. */
type LowStockColumn = 'name' | 'category' | 'stockQty' | 'status' | 'updatedAt';
const DIRECTIONS: SortDirections<LowStockColumn> = {
  name: 'ASC',
  category: 'ASC',
  stockQty: 'ASC',
  status: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_SORT: TableSort<LowStockColumn> = { column: 'updatedAt', direction: 'DESC' };

const VIEW_OPTIONS = [
  { value: 'all', label: 'Low and out' },
  { value: 'Out of Stock', label: 'Out of stock' },
  { value: 'Low Stock', label: 'Low' },
];

const STATUS_TONE: Record<string, string> = {
  'Out of Stock': TONE_BADGE.danger,
  'Low Stock': TONE_BADGE.warning,
};

/** What an item is counted in, for its quantities on this screen. */
function unitsOf(medicine: Medicine, unitLabel?: string | null): QtyUnits {
  return { unitsPerPack: medicine.unitsPerPurchaseUnit, packLabel: medicine.purchaseUnitLabel, unitLabel: unitLabel || medicine.salesUnitLabel };
}

/** Loose stock as the pharmacy shows quantities: "4 strips + 3 tablets". */
function inPacks(qty: unknown, medicine: Medicine): string {
  return showQty(qty, unitsOf(medicine));
}

/**
 * Low stock — items at or below their minimum, and items with none left.
 *
 * The list is the item master filtered on the status the stock summary counts,
 * paged and sorted on the server. The shortfall is to the item's reorder level
 * (its minimum when no reorder level is set); the suggested quantity is the
 * reorder engine's, shown to roles that may raise purchase orders, and the
 * orders themselves are drafted on the Reorder screen.
 */
export default function LowStockPage() {
  const { activePharmacyId, activeBranch, currentUser, hasAccess, stockSupplyMode } = useRBAC();
  const toast = useToast();
  // With a godown or hub, a pharmacy that is short asks its supplier for the
  // stock; buying it in is the godown's or hub's purchase, not this shelf's.
  const internalSupply = usesInternalSupply(stockSupplyMode);
  const supplierWord = stockSupplyMode === 'hub' ? 'hub' : 'godown';
  const canRequest = internalSupply && Boolean(activePharmacyId) && hasAccess('CAN_MANAGE_STOCK');

  // GET medicines/summary takes stock or expiry (controller L325); the
  // medicines list accepts both as well (L278).
  const canView = hasAccess('CAN_MANAGE_INVENTORY');
  // Reorder suggestions and drafting POs are purchase routes (controller L3260).
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const purchaseHelp = permissionHelp('see reorder quantities or draft purchase orders', currentUser?.role, [
    'tenant:pharmacy.inventory:purchase',
  ]);

  const [view, setView] = useState<LowStockView>('all');
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePersistentSort('inventory.lowStock', DEFAULT_SORT, DIRECTIONS);
  const [rows, setRows] = useState<Medicine[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const { page, pageSize, setPage, setPageSize } = usePageState(
    `${activePharmacyId ?? ''}|${view}|${search.trim()}|${sortParam(sort)}`,
  );

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const result = await stockCareApi.medicines({
        ...lowStockStatusFilter(view),
        ...(activePharmacyId ? { pharmacyId: activePharmacyId } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        // A tie on the sorted column falls back to the name, so a page break
        // never splits the same order two ways.
        sortBy: sort.column === 'name' ? sortParam(sort) : [sortParam(sort), 'name:ASC'],
        limit: pageSize,
        page,
      });
      const lastPage = pageCount(result.meta.totalItems, pageSize);
      if (result.data.length === 0 && page > lastPage) {
        setPage(lastPage);
        return;
      }
      setRows(result.data);
      setTotal(result.meta.totalItems);
    } catch (loadError) {
      setRows([]);
      setTotal(0);
      setError(loadError instanceof Error ? loadError.message : 'Could not load the low-stock list.');
    } finally {
      setIsLoading(false);
    }
  }, [canView, view, activePharmacyId, search, sort, page, pageSize, setPage]);

  useDebouncedLoadEffect(load, [load, version], 250);

  // Tenant-wide figures: the endpoint takes no location.
  const [summary, setSummary] = useState<MedicineSummary | null>(null);
  const [suggestions, setSuggestions] = useState<ReorderSuggestion[]>([]);
  const [onOrder, setOnOrder] = useState<Record<string, number>>({});
  const loadSide = useCallback(async () => {
    if (!canView) return;
    const [summaryData, report] = await Promise.all([
      inventoryApi.summary(),
      canPurchase ? inventoryApi.reorderSuggestions({}) : Promise.resolve(null),
    ]);
    setSummary(summaryData);
    setSuggestions(report?.suggestions ?? []);
    setOnOrder(report?.onOrder ?? {});
  }, [canView, canPurchase]);

  useLoadEffect(loadSide, [loadSide, version]);

  const suggestionById = useMemo(
    () => new Map(suggestions.map((suggestion) => [suggestion.medicineId, suggestion])),
    [suggestions],
  );
  const lines = useMemo(
    () =>
      rows.map((medicine) =>
        lowStockLine(medicine, {
          atCounter: Boolean(activePharmacyId),
          suggestion: canPurchase ? (suggestionById.get(medicine.id) ?? null) : null,
        }),
      ),
    [rows, activePharmacyId, canPurchase, suggestionById],
  );
  const suggestedCost = useMemo(
    () => suggestions.reduce((sum, suggestion) => sum + (Number(suggestion.estimatedCost) || 0), 0),
    [suggestions],
  );

  const requestFromSupplier = async () => {
    if (!activePharmacyId) return;
    await toast.run(() => supplyApi.suggestRequisition(activePharmacyId), {
      success: (result) =>
        result
          ? `${result.code} drafted for the ${supplierWord} - open Internal Supply to send it.`
          : `Nothing at ${activeBranch.name} is below its reorder level.`,
      failure: 'The requisition could not be drafted.',
    });
  };

  const isFiltered = view !== 'all' || search.trim() !== '';
  const resetFilters = () => {
    setView('all');
    setSearch('');
  };

  const columns = useMemo<ColumnDef<LowStockLine>[]>(() => {
    const columns: ColumnDef<LowStockLine>[] = [
      {
        id: 'name',
        header: 'Medicine',
        enableSorting: true,
        cell: ({ row: { original: line } }) => (
          <>
            <div className="font-semibold text-foreground">{line.medicine.name}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {line.medicine.code}
              {line.medicine.strength ? ` • ${line.medicine.strength}` : ''}
              {line.medicine.supplierName ? ` • ${line.medicine.supplierName}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'category',
        header: 'Category',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: line } }) => line.medicine.category || '—',
      },
      {
        // The figure the shortfall is worked from; where the rest of the
        // item's stock sits opens on hover.
        id: 'stockQty',
        header: activePharmacyId ? 'At this pharmacy' : 'On hand',
        enableSorting: true,
        meta: { align: 'right', className: 'whitespace-nowrap tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: line } }) => {
          const stock = itemStockLine(line.medicine, Boolean(activePharmacyId));
          return (
            <HoverInfo
              content={
                <>
                  {stock.here !== null && <InfoRow label="At this pharmacy" value={showQty(stock.here, unitsOf(line.medicine, stock.unit))} />}
                  {stockSupplyMode === 'godown' && <InfoRow label="Godown" value={showQty(stock.warehouse, unitsOf(line.medicine, stock.unit))} />}
                  {/* The other pharmacies only: this one has its own line above, so the
                      lines add up to the total instead of counting this shelf twice. */}
                  {stock.here !== null ? (
                    <InfoRow label="Other pharmacies" value={showQty(Math.max(0, stock.counters - stock.here), unitsOf(line.medicine, stock.unit))} />
                  ) : (
                    <InfoRow label="Pharmacies" value={showQty(stock.counters, unitsOf(line.medicine, stock.unit))} />
                  )}
                  <InfoRow label="Total on hand" value={showQty(stock.total, unitsOf(line.medicine, stock.unit))} strong />
                  {stock.note && <p className="mt-2 text-warning-emphasis leading-snug">{stock.note}</p>}
                </>
              }
            >
              {inPacks(line.onHand, line.medicine)}
            </HoverInfo>
          );
        },
      },
      {
        id: 'min',
        header: 'Min',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: line } }) => inPacks(line.medicine.minStockLevel, line.medicine),
      },
      {
        id: 'reorderLevel',
        header: 'Reorder level',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: line } }) =>
          line.medicine.reorderLevel > 0 ? inPacks(line.medicine.reorderLevel, line.medicine) : '—',
      },
      {
        id: 'shortBy',
        header: 'Short by',
        meta: { align: 'right', className: 'tabular-nums font-bold text-danger-emphasis' },
        cell: ({ row: { original: line } }) => (line.shortBy > 0 ? inPacks(line.shortBy, line.medicine) : '—'),
      },
    ];
    if (canPurchase) {
      columns.push({
        id: 'suggested',
        header: 'Suggested',
        meta: { align: 'right', className: 'whitespace-nowrap tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: line } }) =>
          line.suggestedQty !== null ? (
            inPacks(line.suggestedQty, line.medicine)
          ) : (onOrder[line.medicine.id] ?? 0) > 0 ? (
            <Link
              href="/purchase/orders?status=OPEN"
              title="Covered by open purchase orders, so nothing more is suggested"
              className="text-xs font-semibold text-muted-foreground hover:underline"
            >
              {/* Open PO lines count packs. */}
              On order {showPackQty(onOrder[line.medicine.id], unitsOf(line.medicine))}
            </Link>
          ) : (
            '—'
          ),
      });
    }
    columns.push(
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center' },
        cell: ({ row: { original: line } }) => (
          <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${STATUS_TONE[line.medicine.status] ?? TONE_BADGE.muted}`}>
            {line.medicine.status}
          </span>
        ),
      },
      dateModifiedColumn<LowStockLine>((line) => line.medicine.updatedAt, { sortable: true }),
      {
        // One action, so it stays a link.
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: line } }) => (
          <Link
            href={`/inventory?view=items&search=${encodeURIComponent(line.medicine.code)}`}
            className="px-2 py-0.5 text-[11px] font-bold bg-muted text-primary-emphasis rounded-sm border border-border inline-flex items-center gap-1"
          >
            <Layers className="w-3 h-3" /> Stock
          </Link>
        ),
      },
    );
    return columns;
  }, [activePharmacyId, canPurchase, onOrder, stockSupplyMode]);

  if (!canView) {
    return (
      <PermissionNote>
        {permissionHelp('open low stock', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.inventory:expiry',
        ])}
      </PermissionNote>
    );
  }

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as LowStockColumn, DIRECTIONS));

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-danger/10 border border-danger/30 rounded-xl text-danger-emphasis">
            <PackageMinus className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Low stock</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Items at or below their minimum, and items with none left
              {activePharmacyId ? ` — stock shown at ${activeBranch.name}` : ' — stock across every location'}.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canRequest && (
            <button onClick={() => void requestFromSupplier()} className={buttonClass.primary}>
              <ShoppingCart className="w-4 h-4" /> Request from {supplierWord}
            </button>
          )}
          {canPurchase ? (
            <Link href="/reorder" className={canRequest ? buttonClass.secondary : buttonClass.primary}>
              <ShoppingCart className="w-4 h-4" /> Create PO from suggestions
            </Link>
          ) : (
            <button disabled title={purchaseHelp} className={buttonClass.primary}>
              <Lock className="w-4 h-4" /> Create PO from suggestions
            </button>
          )}
        </div>
      </div>

      {!canPurchase && <PermissionNote>{purchaseHelp}</PermissionNote>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Out of stock" value={summary ? count(summary.outOfStock) : '—'} tone="text-danger-emphasis" note="Nothing on the shelf" />
        <Tile label="Low stock" value={summary ? count(summary.lowStock) : '—'} tone="text-warning-emphasis" note="At or below the minimum" />
        <Tile
          label="Reorder suggestions"
          value={canPurchase ? count(suggestions.length) : '—'}
          tone="text-primary-emphasis"
          note={
            canPurchase
              ? canSeeCosts
                ? `${moneyWhole(suggestedCost)} estimated`
                : 'Level and velocity based'
              : 'Needs the purchase permission'
          }
        />
        <Tile
          label="Near expiry / expired"
          value={summary ? `${count(summary.nearExpiry)} / ${count(summary.expired ?? 0)}` : '—'}
          tone="text-foreground"
          note={
            <Link href="/inventory/expiry" className="text-primary-emphasis font-bold hover:underline">
              Open Expiry
            </Link>
          }
        />
      </div>

      <Notice tone="muted">
        An item is counted once, under its most urgent status: a low item that is also near expiry is listed on
        Expiry, not here. Tile counts cover every location.
      </Notice>

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Medicine, salt, code or manufacturer…"
          filters={
            <DataTableFilter
              label="Stock status"
              value={view}
              onChange={(value) => setView(value as LowStockView)}
              options={VIEW_OPTIONS}
            />
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => setVersion((value) => value + 1)}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={lines}
          getRowId={(line) => line.medicine.id}
          loading={isLoading}
          noun="items"
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            search.trim() ? 'Nothing low or out of stock matches that search.' : 'Nothing is low or out of stock.'
          }
        />
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  tone,
  note,
}: {
  label: string;
  value: string;
  tone: string;
  note: React.ReactNode;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-xl font-black mt-1 tabular-nums ${tone}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-1">{note}</div>
    </div>
  );
}
