'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useSearchParams } from 'next/navigation';
import { BookOpen, Download, Eye, Loader2, Route } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { pharmacyOptionLabel } from '@/lib/locationLabels';
import { useToast } from '@/lib/toast';
import { inventoryApi, locationMastersApi, type Warehouse } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import {
  decodeLocation,
  encodeLocation,
  fefoOverrideText,
  ledgerCsv,
  ledgerQuery,
  BELOW_STOCK_FILTER,
  MOVEMENT_TYPE_TONE,
  movementTypeLabel,
  wentBelowStock,
  movementTotalsByType,
  runningLedger,
  STOCK_MOVEMENT_TYPES,
  type LedgerFilters,
  type LedgerMovement,
} from '@/lib/inventoryStock';
import { movementDelta, movementLocation } from '@/lib/batchTracking';
import { count, daysAgoIso, formatDateTime, money, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { sortParam, toggleSort, type SortDirections } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows, usePageState } from '@/lib/usePagination';
import { pageCount } from '@/lib/pagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { Modal, Notice, buttonClass, inputClass } from '@/components/ui/form';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import {
  KpiTile,
  LedgerSearch,
  StockPageHeader,
  StockViewsNav,
  saveCsv,
  type PickedItem,
} from './stockViewParts';

/** What a movement counts in: its own item's pack and loose unit. */
function unitsOf(row: LedgerMovement | undefined): QtyUnits {
  return { unitsPerPack: row?.unitsPerPurchaseUnit, packLabel: row?.purchaseUnitLabel, unitLabel: row?.salesUnitLabel };
}

type LedgerColumn = 'transactionDate' | 'type' | 'quantity' | 'newStock';

const LEDGER_SORT: SortDirections<LedgerColumn> = {
  transactionDate: 'DESC',
  type: 'ASC',
  quantity: 'DESC',
  newStock: 'DESC',
};

/**
 * 50 pages of 100: the running view's read, and the export's fallback when
 * the server export fails - bounded so a click cannot pull the whole history.
 */
const EXPORT_MAX_PAGES = 50;

/** `PHARMACY_EXPORT_ROW_CAP`: the most rows `stock-transactions/export` writes. */
const SERVER_EXPORT_CAP = 10_000;

type LedgerView = 'movements' | 'running';

/** One line of the running view: the movement, its signed change, and the net so far. */
type RunningLine = { row: LedgerMovement; delta: number; runningNet: number };

const TYPE_OPTIONS = [
  { value: '', label: 'All types' },
  ...STOCK_MOVEMENT_TYPES.map((option) => ({ value: option, label: option })),
  { value: BELOW_STOCK_FILTER, label: 'Went below stock' },
];

function LedgerScreen() {
  const searchParams = useSearchParams();
  const { activePharmacyId, branches, currentUser, hasAccess, stockSupplyMode } = useRBAC();
  const toast = useToast();
  const canStock = hasAccess('CAN_MANAGE_STOCK');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  // Godowns exist only in godown mode.
  const canSeeWarehouses = hasAccess('CAN_MANAGE_BRANCHES') && stockSupplyMode === 'godown';

  const [item, setItem] = useState<PickedItem | null>(null);
  const [type, setType] = useState('');
  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  // Opens on the counter being worked at, as the batch register does.
  const [location, setLocation] = useState(
    activePharmacyId ? encodeLocation({ type: 'pharmacy', id: activePharmacyId }) : '',
  );
  // A counter switched in the sidebar moves the filter with it.
  const [seenCounter, setSeenCounter] = useState(activePharmacyId);
  if (seenCounter !== activePharmacyId) {
    setSeenCounter(activePharmacyId);
    setLocation(activePharmacyId ? encodeLocation({ type: 'pharmacy', id: activePharmacyId }) : '');
  }
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePersistentSort<LedgerColumn>(
    'inventory.ledger.movements',
    { column: 'transactionDate', direction: 'DESC' },
    LEDGER_SORT,
  );
  const [view, setView] = useState<LedgerView>('movements');
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as LedgerColumn, LEDGER_SORT));
  const [detail, setDetail] = useState<LedgerMovement | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // `/inventory/ledger?medicineId=` opens on one item's movements.
  const linkedMedicineId = searchParams.get('medicineId');
  const loadLinkedItem = useCallback(async () => {
    if (!canStock || !linkedMedicineId) return;
    const medicine = await inventoryApi.getMedicine(linkedMedicineId).catch(() => null);
    if (medicine) setItem({ id: medicine.id, name: medicine.name, code: medicine.code });
  }, [canStock, linkedMedicineId]);
  useLoadEffect(loadLinkedItem, [loadLinkedItem]);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const loadWarehouses = useCallback(async () => {
    if (!canStock || !canSeeWarehouses) return;
    setWarehouses(await locationMastersApi.warehouses());
  }, [canStock, canSeeWarehouses]);
  useLoadEffect(loadWarehouses, [loadWarehouses]);

  const filters: LedgerFilters = useMemo(
    () => ({
      medicineId: item?.id ?? null,
      types: type && type !== BELOW_STOCK_FILTER ? [type] : [],
      belowStock: type === BELOW_STOCK_FILTER,
      dateFrom,
      dateTo,
      location: decodeLocation(location),
      search,
    }),
    [item, type, dateFrom, dateTo, location, search],
  );
  const query = useMemo(() => ledgerQuery(filters), [filters]);
  const filterKey = JSON.stringify(query);
  const isRunning = view === 'running' && Boolean(item);
  // The running tab with no item yet asks for one in place of the table.
  const isPickingItem = view === 'running' && !item;
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (isPickingItem) searchRef.current?.focus();
  }, [isPickingItem]);

  // Server-paged movements.
  const pageState = usePageState(`${filterKey}|${sortParam(sort)}`);
  const { page, pageSize, setPage } = pageState;
  const [rows, setRows] = useState<LedgerMovement[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canStock || isRunning) return;
    setIsLoading(true);
    const result = await inventoryStockApi.ledgerPage({
      ...query,
      limit: pageSize,
      page,
      sortBy: sortParam(sort),
    });
    const lastPage = pageCount(result.meta.totalItems, pageSize);
    if (result.data.length === 0 && page > lastPage) {
      setPage(lastPage);
      return;
    }
    setRows(result.data);
    setTotal(result.meta.totalItems);
    setIsLoading(false);
  }, [canStock, isRunning, query, page, pageSize, sort, setPage]);

  useDebouncedLoadEffect(load, [load], 300);

  // The running view: every movement of the one item, oldest first.
  const [allRows, setAllRows] = useState<LedgerMovement[]>([]);
  const [allComplete, setAllComplete] = useState(true);
  const [isRunningLoading, setIsRunningLoading] = useState(false);

  const loadRunning = useCallback(async () => {
    if (!canStock || !isRunning) return;
    setIsRunningLoading(true);
    const result = await inventoryStockApi.ledgerAll(query, EXPORT_MAX_PAGES);
    setAllRows(result.rows);
    setAllComplete(result.isComplete);
    setIsRunningLoading(false);
  }, [canStock, isRunning, query]);

  useDebouncedLoadEffect(loadRunning, [loadRunning], 300);

  const running = useMemo(() => runningLedger(allRows), [allRows]);
  const typeTotals = useMemo(() => movementTotalsByType(allRows), [allRows]);
  // The running view follows one item, so its totals can carry that item's units.
  const itemRow = allRows.find((row) => row.salesUnitLabel);
  const itemUnits = unitsOf(itemRow);
  const runningPage = usePagedRows(running.lines, filterKey);

  const exportCsv = async () => {
    setIsExporting(true);
    // The server export honours these filters and the sort, up to 10,000
    // rows, and drops cost columns for a no-cost user.
    try {
      await inventoryStockApi.exportLedger({ ...query, sortBy: sortParam(sort) });
      setIsExporting(false);
      toast.success(
        total > SERVER_EXPORT_CAP
          ? `Exported the first ${count(SERVER_EXPORT_CAP)} of ${count(total)} movements - narrow the dates for the rest.`
          : 'Stock ledger exported.',
      );
      return;
    } catch {
      // Fall back to building the file here from the paged list.
    }
    const result = await inventoryStockApi.ledgerAll(query, EXPORT_MAX_PAGES);
    setIsExporting(false);
    if (result.rows.length === 0) {
      toast.info('Nothing to export for these filters.');
      return;
    }
    saveCsv(
      `stock-ledger-${dateFrom || 'start'}-to-${dateTo || todayIso()}.csv`,
      ledgerCsv(result.rows, { includeCosts: canSeeCosts }),
    );
    if (result.isComplete) toast.success(`Exported ${count(result.rows.length)} movements.`);
    else
      toast.info(
        `Exported the first ${count(result.rows.length)} of ${count(result.totalItems)} movements - narrow the dates for the rest.`,
      );
  };

  const hasFilters = Boolean(item || type || location || search.trim());
  const isFiltered = hasFilters || dateFrom !== daysAgoIso(30) || dateTo !== todayIso();
  const clearFilters = () => {
    setItem(null);
    setType('');
    setLocation('');
    setSearch('');
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
    setView('movements');
  };

  // Pharmacies, then godowns; one flat list, so each godown says what it is.
  const locationOptions = useMemo(
    () => [
      { value: '', label: 'All locations' },
      ...branches.map((counter) => ({
        value: encodeLocation({ type: 'pharmacy', id: counter.id }),
        label: pharmacyOptionLabel(counter, stockSupplyMode),
      })),
      ...warehouses.map((warehouse) => ({
        value: encodeLocation({ type: 'warehouse', id: warehouse.id }),
        label: `${warehouse.name} (godown)`,
      })),
    ],
    [branches, warehouses, stockSupplyMode],
  );

  const movementColumns = useMemo<ColumnDef<LedgerMovement>[]>(() => {
    const columns: ColumnDef<LedgerMovement>[] = [
      {
        id: 'transactionDate',
        header: 'When',
        enableSorting: true,
        meta: { className: 'text-xs text-muted-foreground tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDateTime(row.transactionDate)}
            <div className="text-[11px]">{row.code}</div>
          </>
        ),
      },
      {
        id: 'item',
        header: 'Item',
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName ?? '—',
      },
      {
        id: 'type',
        header: 'Type',
        enableSorting: true,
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
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: row } }) => {
          const delta = movementDelta(row);
          return (
            <span className={delta < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
              {delta > 0 ? '+' : ''}
              {showQty(delta, unitsOf(row))}
            </span>
          );
        },
      },
      {
        id: 'newStock',
        header: 'Balance',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <>
            {showQty(row.newStock, unitsOf(row))}
            <div className="text-[11px] text-muted-foreground">
              from {showQty(row.previousStock, unitsOf(row))}
            </div>
          </>
        ),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'amount',
        header: 'Amount',
        meta: { align: 'right', className: 'tabular-nums text-info-emphasis' },
        cell: ({ row: { original: row } }) =>
          row.amount === null || row.amount === undefined ? '—' : money(row.amount),
      });
    }
    columns.push({
      id: 'actions',
      header: 'Actions',
      meta: { align: 'center' },
      cell: ({ row: { original: row } }) => (
        <RowActions
          label={`Actions for ${row.code}`}
          actions={[
            { label: 'Details', icon: Eye, onSelect: () => setDetail(row) },
            {
              label: 'This item',
              icon: Route,
              title: 'Follow this item as a running account',
              onSelect: () => {
                setItem({ id: row.medicineId, name: row.medicineName ?? 'Item', code: '' });
                setView('running');
              },
              hidden: item?.id === row.medicineId,
            },
          ]}
        />
      ),
    });
    return columns;
  }, [canSeeCosts, item?.id]);

  const runningColumns = useMemo<ColumnDef<RunningLine>[]>(
    () => [
      {
        id: 'transactionDate',
        header: 'When',
        meta: { className: 'text-xs text-muted-foreground tabular-nums' },
        cell: ({ row: { original: line } }) => formatDateTime(line.row.transactionDate),
      },
      {
        id: 'type',
        header: 'Type',
        cell: ({ row: { original: line } }) => (
          <span
            className={`font-bold ${
              wentBelowStock(line.row)
                ? 'text-danger-emphasis'
                : (MOVEMENT_TYPE_TONE[line.row.type] ?? 'text-foreground')
            }`}
          >
            {movementTypeLabel(line.row)}
          </span>
        ),
      },
      {
        id: 'batch',
        header: 'Batch',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: line } }) => line.row.batchNo ?? '—',
      },
      {
        id: 'location',
        header: 'Location',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: line } }) => movementLocation(line.row),
      },
      {
        id: 'reference',
        header: 'Reference',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: line } }) => line.row.referenceCode ?? line.row.code,
      },
      {
        id: 'delta',
        header: 'In / out',
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: line } }) => (
          <span className={line.delta < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
            {line.delta > 0 ? '+' : ''}
            {showQty(line.delta, unitsOf(line.row))}
          </span>
        ),
      },
      {
        id: 'newStock',
        header: 'Batch balance',
        meta: { align: 'right', className: 'tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: line } }) => showQty(line.row.newStock, unitsOf(line.row)),
      },
      {
        // Net units moved since the first movement shown — one item, so one unit.
        id: 'runningNet',
        header: () => <span title="Net units moved since the first movement shown">Running net</span>,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: line } }) => (
          <>
            {line.runningNet > 0 ? '+' : ''}
            {showQty(line.runningNet, unitsOf(line.row))}
          </>
        ),
      },
    ],
    [],
  );

  if (!canStock) {
    return (
      <PermissionNote>
        {permissionHelp('open the stock ledger', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-6">
      <StockPageHeader
        icon={BookOpen}
        title="Stock ledger"
        subtitle="Every stock movement - receipts, sales, transfers, corrections - with the balance it left behind."
        actions={
          <button onClick={() => void exportCsv()} disabled={isExporting} className={buttonClass.secondary}>
            {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Export CSV
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StockViewsNav />
        <div
          role="tablist"
          aria-label="Ledger view"
          className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border text-xs shrink-0"
        >
          {(
            [
              ['movements', 'All movements'],
              ['running', 'Running (item)'],
            ] as const
          ).map(([key, label]) => {
            const selected = view === key;
            return (
              <button
                key={key}
                role="tab"
                aria-selected={selected}
                onClick={() => setView(key)}
                className={`h-full px-3 rounded-md text-xs font-bold transition-all ${
                  selected ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {isRunning && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiTile label="Movements" value={count(running.lines.length)} hint={item?.name} />
            <KpiTile label="Units in" tone="success" value={`+${showQty(running.inQty, itemUnits)}`} />
            <KpiTile label="Units out" tone="danger" value={`−${showQty(running.outQty, itemUnits)}`} />
            <KpiTile
              label="Net change"
              tone={running.net < 0 ? 'danger' : 'primary'}
              value={`${running.net > 0 ? '+' : ''}${showQty(running.net, itemUnits)}`}
              hint="Across the period and location chosen"
            />
          </div>

          {typeTotals.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {typeTotals.map((entry) => (
                <span
                  key={entry.type}
                  className="px-2.5 py-1 rounded-lg border border-border bg-card tabular-nums"
                >
                  <span className={`font-bold ${MOVEMENT_TYPE_TONE[entry.type] ?? 'text-foreground'}`}>
                    {entry.type}
                  </span>{' '}
                  <span className="text-muted-foreground">
                    ×{count(entry.count)} • +{showQty(entry.inQty, itemUnits)} / −{showQty(entry.outQty, itemUnits)}
                  </span>
                </span>
              ))}
            </div>
          )}

          {!allComplete && (
            <Notice tone="warning">
              Only the first {count(allRows.length)} movements are in this view. Narrow the dates to see
              the rest.
            </Notice>
          )}
        </>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <>
              <LedgerSearch
                item={item}
                onItemChange={setItem}
                search={search}
                onSearchChange={setSearch}
                inputRef={searchRef}
              />
              <DataTableFilter label="Movement type" value={type} onChange={setType} options={TYPE_OPTIONS} />
              <DataTableFilter
                label="Location"
                value={location}
                onChange={setLocation}
                options={locationOptions}
                className="w-full sm:w-48"
              />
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
            </>
          }
          isFiltered={isFiltered}
          onReset={clearFilters}
          onRefresh={() => void (isRunning ? loadRunning() : load())}
          isRefreshing={isRunning ? isRunningLoading : isLoading}
        />

        {isPickingItem ? (
          <div className="rounded-xl border border-dashed border-border bg-card px-4 py-10 flex flex-col items-center gap-3 text-center">
            <p className="text-sm font-bold text-foreground">Which item do you want to follow?</p>
            <p className="text-xs text-muted-foreground">
              Type its name in the search box above and pick it from the list. The running view then
              lists its movements oldest first, with the stock after each.
            </p>
          </div>
        ) : isRunning ? (
          <DataTable
            columns={runningColumns}
            data={runningPage.pageRows}
            getRowId={(line) => line.row.id}
            loading={isRunningLoading}
            loadingText="Loading the item's movements…"
            noun="movements"
            total={runningPage.total}
            page={runningPage.page}
            pageSize={runningPage.pageSize}
            onPageChange={runningPage.setPage}
            onPageSizeChange={runningPage.setPageSize}
            stickyLastColumn={false}
            emptyState="No movement of this item in the period."
          />
        ) : (
          <DataTable
            columns={movementColumns}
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
            sort={sort}
            onSort={onSort}
            emptyState={hasFilters ? 'No movement matches these filters.' : 'No stock movement in this period.'}
          />
        )}
      </div>

      {detail && (
        <MovementDetail movement={detail} canSeeCosts={canSeeCosts} onClose={() => setDetail(null)} />
      )}
    </div>
  );
}

function MovementDetail({
  movement,
  canSeeCosts,
  onClose,
}: {
  movement: LedgerMovement;
  canSeeCosts: boolean;
  onClose: () => void;
}) {
  const delta = movementDelta(movement);
  const facts: Array<[string, React.ReactNode]> = [
    ['When', formatDateTime(movement.transactionDate)],
    ['Type', movementTypeLabel(movement)],
    ['Item', movement.medicineName ?? '—'],
    ['Batch', movement.batchNo ?? '—'],
    ['Location', movementLocation(movement)],
    [
      'Change',
      `${delta > 0 ? '+' : ''}${showQty(delta, unitsOf(movement))} (${showQty(movement.previousStock, unitsOf(movement))} → ${showQty(movement.newStock, unitsOf(movement))})`,
    ],
    ['Reference', [movement.referenceType, movement.referenceCode].filter(Boolean).join(' · ') || '—'],
    ['Reason', movement.reason ?? '—'],
    ['Recorded by', movement.createdByName ?? '—'],
    // Blank means FEFO picked the batch; an override names why and who.
    [
      'FEFO override',
      fefoOverrideText(movement) || 'None',
    ],
    ['Notes', movement.notes ?? '—'],
    ...(canSeeCosts
      ? ([
          ['Unit cost', movement.unitPrice === null || movement.unitPrice === undefined ? '—' : money(movement.unitPrice)],
          ['Amount', movement.amount === null || movement.amount === undefined ? '—' : money(movement.amount)],
        ] as Array<[string, React.ReactNode]>)
      : []),
  ];
  return (
    <Modal
      title={`Movement ${movement.code}`}
      description={movement.medicineName ?? undefined}
      icon={BookOpen}
      size="md"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={buttonClass.secondary}>
          Close
        </button>
      }
    >
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-3">
        {facts.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
            <dd className="sm:col-span-2 text-foreground tabular-nums">{value}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Modal>
  );
}

export default function StockLedgerPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the ledger…</div>}>
      <LedgerScreen />
    </Suspense>
  );
}
