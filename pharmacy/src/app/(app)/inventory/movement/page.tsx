'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { Hourglass, TrendingDown } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  stockCareApi,
  type InventoryAgeingReport,
  type AgeingRow,
  type MovementItem,
  type MovementReport,
} from '@/lib/api/stockCareApi';
import {
  MOVEMENT_LABELS,
  movementCards,
  movementRows,
  sortRows,
  TONE_BADGE,
  type MovementView,
} from '@/lib/stockCare';
import { clampDays, count, formatDate, money, moneyWhole, showQty, todayIso, unitWord } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Notice, Segmented, Toggle, inputClass } from '@/components/ui/form';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';

type Tab = 'movement' | 'ageing';

type MovementColumn = 'medicineName' | 'onHandQty' | 'soldQty' | 'daysOfCover' | 'daysSinceLastSale' | 'stockValue';
const MOVEMENT_DIRECTIONS: SortDirections<MovementColumn> = {
  medicineName: 'ASC',
  onHandQty: 'DESC',
  soldQty: 'ASC',
  daysOfCover: 'DESC',
  daysSinceLastSale: 'DESC',
  stockValue: 'DESC',
};

const WINDOW_PRESETS = [30, 60, 90, 180, 365] as const;

const VIEW_OPTIONS = [
  { value: 'dead', label: 'Dead' },
  { value: 'slow', label: 'Slow' },
  { value: 'medium', label: 'Medium' },
  { value: 'all', label: 'All' },
];

/**
 * Dead / slow stock — what is not selling, and how long it has sat.
 *
 * Two different questions. Movement is demand: days of cover at the rate it
 * has been leaving the shelf over a window. Ageing is holding: how long ago
 * the batch arrived. A slow item received yesterday is young stock; old stock
 * of a fast item is invisible to the movement report. Both are tenant-wide:
 * neither endpoint takes a location.
 */
export default function MovementPage() {
  const { currentUser, hasAccess } = useRBAC();

  // reports/movement takes stock (controller L4146).
  const canMovement = hasAccess('CAN_MANAGE_STOCK');
  // reports/inventory-ageing takes stock or costs (controller L3009-3012).
  const canAgeing = hasAccess('CAN_MANAGE_STOCK') || hasAccess('CAN_VIEW_COSTS');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');

  const [chosenTab, setChosenTab] = useState<Tab>('movement');
  const tab: Tab = canMovement ? chosenTab : 'ageing';

  if (!canMovement && !canAgeing) {
    return (
      <PermissionNote>
        {permissionHelp('open dead and slow stock', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.costs:read',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-warning/10 border border-warning/30 rounded-xl text-warning-emphasis">
            <TrendingDown className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Dead / slow stock</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              What is not selling, and how long it has sat on the shelf. Every location together.
            </p>
          </div>
        </div>
      </div>

      {canMovement && canAgeing && (
        <div className="w-full sm:w-80">
          <Segmented<Tab>
            ariaLabel="Report"
            options={[
              { value: 'movement', label: 'Movement' },
              { value: 'ageing', label: 'Stock ageing' },
            ]}
            value={tab}
            onChange={setChosenTab}
          />
        </div>
      )}

      {!canMovement && (
        <PermissionNote>
          {permissionHelp('see the movement analysis', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
        </PermissionNote>
      )}

      {tab === 'movement' && canMovement && <MovementSection canSeeCosts={canSeeCosts} />}
      {tab === 'ageing' && canAgeing && <AgeingSection canSeeCosts={canSeeCosts} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function MovementSection({ canSeeCosts }: { canSeeCosts: boolean }) {
  const [windowInput, setWindowInput] = useState('90');
  const windowDays = clampDays(windowInput, 1, 365, 90);
  const [view, setView] = useState<MovementView>('dead');
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<MovementReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setReport(await stockCareApi.movement({ windowDays }));
    } catch (loadError) {
      setReport(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not build the movement analysis.');
    } finally {
      setIsLoading(false);
    }
  }, [windowDays]);

  useDebouncedLoadEffect(load, [load], 300);

  const cards = useMemo(() => movementCards(report?.summary), [report]);

  const [sort, setSort] = usePersistentSort<MovementColumn>(
    'inventory.movement',
    { column: 'stockValue', direction: 'DESC' },
    MOVEMENT_DIRECTIONS,
  );
  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = movementRows(report?.items ?? [], view, { includeEmpty }).filter(
      (item) => !term || item.medicineName.toLowerCase().includes(term),
    );
    // Without cost visibility the value column is gone; sort by stock instead.
    const column: keyof MovementItem = !canSeeCosts && sort.column === 'stockValue' ? 'onHandQty' : sort.column;
    return sortRows(filtered, (item) => item[column], sort.direction);
  }, [report, view, includeEmpty, search, sort, canSeeCosts]);
  const paged = usePagedRows(rows, `${windowDays}|${view}|${includeEmpty}|${search.trim()}|${sort.column}:${sort.direction}`);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as MovementColumn, MOVEMENT_DIRECTIONS));
  // Without cost visibility the value column is gone; the header shows the stock sort used instead.
  const shownSort: TableSort<MovementColumn> =
    !canSeeCosts && sort.column === 'stockValue' ? { column: 'onHandQty', direction: sort.direction } : sort;

  const isFiltered = search.trim() !== '' || view !== 'dead' || includeEmpty || windowInput !== '90';
  const resetFilters = () => {
    setSearch('');
    setView('dead');
    setIncludeEmpty(false);
    setWindowInput('90');
  };

  const columns = useMemo<ColumnDef<MovementItem>[]>(() => {
    const columns: ColumnDef<MovementItem>[] = [
      {
        id: 'medicineName',
        header: 'Medicine',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: item } }) => item.medicineName,
      },
      {
        id: 'movement',
        header: 'Class',
        meta: { align: 'center' },
        cell: ({ row: { original: item } }) => {
          const label = MOVEMENT_LABELS[item.movement];
          return (
            <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${TONE_BADGE[label?.tone ?? 'muted']}`}>
              {label?.label ?? item.movement}
            </span>
          );
        },
      },
      {
        id: 'onHandQty',
        header: 'On hand',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: item } }) =>
          showQty(item.onHandQty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel }),
      },
      {
        id: 'soldQty',
        header: 'Out in window',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground whitespace-nowrap' },
        cell: ({ row: { original: item } }) => (
          <>
            {showQty(item.soldQty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel })}
            {item.dailyVelocity > 0 && (
              <div className="text-[11px]">
                {`${item.dailyVelocity.toFixed(2)} ${unitWord(item.salesUnitLabel, 2)}`.trim()}/day
              </div>
            )}
          </>
        ),
      },
      {
        id: 'daysOfCover',
        header: 'Days of cover',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: item } }) => (item.daysOfCover === null ? '—' : count(item.daysOfCover)),
      },
      {
        id: 'daysSinceLastSale',
        header: 'Since last out',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: item } }) =>
          item.daysSinceLastSale === null ? 'Never' : `${count(item.daysSinceLastSale)}d`,
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'Value',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-info-emphasis' },
        cell: ({ row: { original: item } }) => (item.stockValue === undefined ? '—' : money(item.stockValue)),
      });
    }
    return columns;
  }, [canSeeCosts]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
        {cards.map((card) => {
          const selected = view === card.movement;
          return (
            <button
              key={card.movement}
              type="button"
              aria-pressed={selected}
              onClick={() => setView(selected ? 'all' : card.movement)}
              className={`text-left p-3 rounded-xl border transition-all ${
                selected ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-border bg-card hover:border-muted-foreground/40'
              }`}
            >
              <span className={`inline-block px-1.5 py-0.5 rounded-sm border text-[11px] font-black ${TONE_BADGE[card.tone]}`}>
                {card.label}
              </span>
              <div className="text-sm font-black text-foreground mt-1.5 tabular-nums">{count(card.count)} items</div>
              {canSeeCosts && card.stockValue !== undefined && (
                <div className="text-[11px] text-muted-foreground tabular-nums">{moneyWhole(card.stockValue)} tied up</div>
              )}
              <div className="text-[11px] text-muted-foreground mt-0.5">{card.hint}</div>
            </button>
          );
        })}
      </div>

      {report && (
        <p className="text-xs text-muted-foreground">
          Sales and issues from {formatDate(report.period.from)} to {formatDate(report.period.to)}. Values at purchase
          price. For what to buy instead, see{' '}
          <Link href="/reorder" className="font-bold text-primary-emphasis hover:underline">
            Reorder
          </Link>
          .
        </p>
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Medicine…"
          filters={
            <>
              <DataTableFilter
                label="Movement view"
                value={view}
                onChange={(value) => setView(value as MovementView)}
                options={VIEW_OPTIONS}
                className="w-full sm:w-32"
              />
              <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Window
                <input
                  type="number"
                  min={1}
                  max={365}
                  list="movement-window-presets"
                  value={windowInput}
                  onChange={(event) => setWindowInput(event.target.value)}
                  aria-label="Window (days)"
                  className={`${inputClass} h-9 w-20 text-[13px] tabular-nums`}
                />
                days
                <datalist id="movement-window-presets">
                  {WINDOW_PRESETS.map((days) => (
                    <option key={days} value={days} />
                  ))}
                </datalist>
              </label>
              <Toggle label="Include items with no stock" on={includeEmpty} onChange={setIncludeEmpty} />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(item) => item.medicineId}
          loading={isLoading}
          loadingText="Building the analysis…"
          noun="items"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={shownSort}
          onSort={onSort}
          stickyLastColumn={false}
          emptyState="Nothing in this view."
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function AgeingSection({ canSeeCosts }: { canSeeCosts: boolean }) {
  const [asOf, setAsOf] = useState(todayIso());
  const [report, setReport] = useState<InventoryAgeingReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setReport(await stockCareApi.inventoryAgeing(asOf ? { dateTo: asOf } : {}));
    } catch (loadError) {
      setReport(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not build the ageing report.');
    } finally {
      setIsLoading(false);
    }
  }, [asOf]);

  useDebouncedLoadEffect(load, [load], 300);

  const columns = useMemo<ColumnDef<AgeingRow>[]>(() => {
    const columns: ColumnDef<AgeingRow>[] = [
      {
        id: 'medicineName',
        header: 'Medicine',
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName,
      },
      {
        id: 'batchNo',
        header: 'Batch',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis font-bold' },
        cell: ({ row: { original: row } }) => row.batchNo ?? '—',
      },
      {
        id: 'receivedAt',
        header: 'Received',
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.receivedAt),
      },
      {
        id: 'ageDays',
        header: 'Age',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => (row.ageDays === null ? '—' : `${count(row.ageDays)}d`),
      },
      {
        id: 'expiryDate',
        header: 'Expiry',
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDate(row.expiryDate)}
            {row.daysToExpiry !== null && row.daysToExpiry <= 90 && (
              <span className="ml-1 font-bold text-danger-emphasis">
                {row.daysToExpiry < 0 ? 'expired' : `${count(row.daysToExpiry)}d`}
              </span>
            )}
          </>
        ),
      },
      {
        id: 'stockQty',
        header: 'On hand',
        meta: { align: 'right', className: 'tabular-nums text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'Value',
        meta: { align: 'right', className: 'tabular-nums text-info-emphasis' },
        cell: ({ row: { original: row } }) => (row.stockValue === undefined ? '—' : money(row.stockValue)),
      });
    }
    return columns;
  }, [canSeeCosts]);

  return (
    <div className="space-y-4">
      {report && (
        <div className="text-xs text-muted-foreground tabular-nums">
          <span className="font-bold text-foreground">{count(report.totals.batchCount)}</span> batches on hand
          {canSeeCosts && report.totals.stockValue !== undefined && <> · {moneyWhole(report.totals.stockValue)} at cost</>}
        </div>
      )}

      {error && <Notice tone="danger">{error}</Notice>}

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
        {(report?.buckets ?? []).map((bucket, index) => (
          <div key={bucket.label} className="p-3 rounded-xl border border-border bg-card">
            <span
              className={`inline-block px-1.5 py-0.5 rounded-sm border text-[11px] font-black ${
                TONE_BADGE[index >= 4 ? 'danger' : index === 3 ? 'warning' : 'muted']
              }`}
            >
              {bucket.label}
            </span>
            <div className="text-sm font-black text-foreground mt-1.5 tabular-nums">
              {canSeeCosts && bucket.stockValue !== undefined
                ? moneyWhole(bucket.stockValue)
                : `${count(bucket.batchCount)} batches`}
            </div>
            {canSeeCosts && bucket.stockValue !== undefined && (
              <div className="text-[11px] text-muted-foreground tabular-nums">{count(bucket.batchCount)} batches</div>
            )}
          </div>
        ))}
        {isLoading && !report && <p className="text-xs text-muted-foreground col-span-full">Building the ageing report…</p>}
      </div>

      {report && report.undated.batchCount > 0 && <Notice tone="warning">{report.undated.note}</Notice>}

      <div className="space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold text-foreground">
          <Hourglass className="w-3.5 h-3.5 text-muted-foreground" /> Oldest stock on the shelf
          <span className="font-normal text-muted-foreground">(the 25 longest held, by arrival date)</span>
        </div>
        <DataTableToolbar
          filters={
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              As of
              <input
                type="date"
                value={asOf}
                max={todayIso()}
                onChange={(event) => setAsOf(event.target.value)}
                aria-label="As of"
                className={`${inputClass} h-9 w-40 text-[13px] tabular-nums`}
              />
            </label>
          }
          isFiltered={asOf !== todayIso()}
          onReset={() => setAsOf(todayIso())}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />
        <DataTable
          columns={columns}
          data={report?.oldest ?? []}
          getRowId={(row) => row.batchId}
          loading={isLoading}
          noun="batches"
          stickyLastColumn={false}
          emptyState="No dated stock on hand."
        />
      </div>
    </div>
  );
}
