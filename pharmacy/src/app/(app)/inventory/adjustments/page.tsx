'use client';

import React, { Suspense, useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ClipboardCheck, Download, Loader2, Lock, Plus, SlidersHorizontal } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, locationMastersApi, type MedicineBatch, type Warehouse } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import {
  ADJUSTMENT_MOVEMENT_TYPES,
  decodeLocation,
  ledgerCsv,
  ledgerQuery,
  MOVEMENT_TYPE_TONE,
  movementTotalsByType,
  sortRows,
  type LedgerMovement,
} from '@/lib/inventoryStock';
import { movementDelta, movementLocation } from '@/lib/batchTracking';
import { count, daysAgoIso, formatDate, formatDateTime, money, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { toggleSort, type SortDirections } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import {
  Field,
  Modal,
  Notice,
  QtyUnit,
  SelectBox,
  Segmented,
  buttonClass,
  inputClass,
} from '@/components/ui/form';
import {
  ItemPicker,
  KpiTile,
  StockPageHeader,
  StockViewsNav,
  saveCsv,
  type PickedItem,
} from '../ledger/stockViewParts';
import { StockTakes } from './StockTakes';
import {
  AdjustmentReasonFields,
  PendingAdjustments,
  useAdjustmentSelfApproval,
} from '@/components/StockAdjustmentRequests';
import { PendingBatchCorrections } from '@/components/BatchCorrections';
import {
  adjustmentReasonError,
  adjustmentSavedMessage,
  type AdjustmentReason,
} from '@/lib/stockAdjustmentRequest';

type Tab = 'adjustments' | 'stock-takes';
type TypeFilter = 'all' | (typeof ADJUSTMENT_MOVEMENT_TYPES)[number];
type AdjustmentColumn = 'transactionDate' | 'medicineName' | 'type' | 'delta';

const ADJUSTMENT_SORT: SortDirections<AdjustmentColumn> = {
  transactionDate: 'DESC',
  medicineName: 'ASC',
  type: 'ASC',
  delta: 'DESC',
};

const TYPE_OPTIONS = [
  { value: 'all', label: 'All corrections' },
  ...ADJUSTMENT_MOVEMENT_TYPES.map((option) => ({ value: option, label: option })),
];

/** 20 pages of 100. Corrections are a small share of the ledger; a period rarely comes near it. */
const MAX_PAGES = 20;

function AdjustmentsScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { activePharmacyId, activeBranch, usesCounters, stockSupplyMode, currentUser, hasAccess } = useRBAC();
  const toast = useToast();

  // Reading movements and stock takes is a stock route; posting an adjustment
  // also takes dispensing (the controller accepts either).
  const canStock = hasAccess('CAN_MANAGE_STOCK');
  const canAdjust = canStock || hasAccess('CAN_ISSUE_STOCK');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');

  // In godown mode a godown's stock is corrected here too, so the godowns are
  // offered by name next to this pharmacy.
  const [godowns, setGodowns] = useState<Warehouse[]>([]);
  const loadGodowns = useCallback(async () => {
    if (stockSupplyMode !== 'godown' || !canStock) {
      setGodowns([]);
      return;
    }
    setGodowns((await locationMastersApi.warehouses()).filter((row) => row.isActive !== false));
  }, [stockSupplyMode, canStock]);
  useLoadEffect(loadGodowns, [loadGodowns]);

  // With counters in use an adjustment is posted at one place; the API
  // refuses one with no location. A godown is such a place.
  const mustPickCounter = usesCounters && !activePharmacyId && godowns.length === 0;

  const tab: Tab = searchParams.get('tab') === 'stock-takes' ? 'stock-takes' : 'adjustments';
  const showTab = (next: Tab) => {
    const params = new URLSearchParams(searchParams.toString());
    if (next === 'stock-takes') params.set('tab', next);
    else params.delete('tab');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [item, setItem] = useState<PickedItem | null>(null);
  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [search, setSearch] = useState('');
  // '' for everywhere, else `pharmacy:<id>` or `warehouse:<id>`.
  const [place, setPlace] = useState(activePharmacyId ? `pharmacy:${activePharmacyId}` : '');
  const [sort, setSort] = usePersistentSort<AdjustmentColumn>(
    'inventory.adjustments',
    { column: 'transactionDate', direction: 'DESC' },
    ADJUSTMENT_SORT,
  );
  const [isAdding, setIsAdding] = useState(false);
  /** Bumped when a request is raised, so the pending list reloads. */
  const [requestsKey, setRequestsKey] = useState(0);

  const query = useMemo(
    () =>
      ledgerQuery({
        types: typeFilter === 'all' ? [...ADJUSTMENT_MOVEMENT_TYPES] : [typeFilter],
        medicineId: item?.id ?? null,
        dateFrom,
        dateTo,
        location: decodeLocation(place),
        search,
      }),
    [typeFilter, item, dateFrom, dateTo, place, search],
  );

  const [rows, setRows] = useState<LedgerMovement[]>([]);
  const [isComplete, setIsComplete] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canStock || tab !== 'adjustments') return;
    setIsLoading(true);
    const result = await inventoryStockApi.ledgerAll(query, MAX_PAGES);
    setRows(result.rows);
    setIsComplete(result.isComplete);
    setIsLoading(false);
  }, [canStock, tab, query]);

  useDebouncedLoadEffect(load, [load], 300);

  const sorted = useMemo(
    () =>
      sortRows(
        rows,
        (row) =>
          sort.column === 'delta'
            ? movementDelta(row)
            : sort.column === 'medicineName'
              ? row.medicineName
              : row[sort.column],
        sort.direction,
      ),
    [rows, sort],
  );
  const paged = usePagedRows(sorted, `${JSON.stringify(query)}|${sort.column}:${sort.direction}`);
  const totals = useMemo(() => {
    let added = 0;
    let removed = 0;
    let fromCounts = 0;
    for (const row of rows) {
      const delta = movementDelta(row);
      if (delta > 0) added += delta;
      else removed -= delta;
      if (row.referenceType === 'Stock Take') fromCounts += 1;
    }
    return { added, removed, fromCounts };
  }, [rows]);
  const byType = useMemo(() => movementTotalsByType(rows), [rows]);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as AdjustmentColumn, ADJUSTMENT_SORT));

  const defaultPlace = activePharmacyId ? `pharmacy:${activePharmacyId}` : '';
  const isFiltered =
    search.trim() !== '' ||
    typeFilter !== 'all' ||
    item !== null ||
    place !== defaultPlace ||
    dateFrom !== daysAgoIso(30) ||
    dateTo !== todayIso();
  const resetFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setItem(null);
    setPlace(defaultPlace);
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
  };

  // The godown filter names this pharmacy and every godown; a flat list, so
  // each godown says what it is.
  const placeOptions = useMemo(
    () => [
      { value: '', label: 'All locations' },
      ...(activePharmacyId
        ? [{ value: `pharmacy:${activePharmacyId}`, label: activeBranch?.name ?? 'This pharmacy' }]
        : []),
      ...godowns.map((godown) => ({ value: `warehouse:${godown.id}`, label: `${godown.name} (godown)` })),
    ],
    [activePharmacyId, activeBranch?.name, godowns],
  );

  const columns = useMemo<ColumnDef<LedgerMovement>[]>(() => {
    const columns: ColumnDef<LedgerMovement>[] = [
      {
        id: 'transactionDate',
        header: 'When',
        enableSorting: true,
        meta: { className: 'text-xs text-muted-foreground tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDateTime(row.transactionDate)}
            <div className="text-[11px]">{row.referenceCode ?? row.code}</div>
          </>
        ),
      },
      {
        id: 'medicineName',
        header: 'Item',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName ?? '—',
      },
      {
        id: 'type',
        header: 'Type',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <span className={`font-bold ${MOVEMENT_TYPE_TONE[row.type] ?? 'text-foreground'}`}>{row.type}</span>
            {row.referenceType && <div className="text-[11px] text-muted-foreground">{row.referenceType}</div>}
          </>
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
        id: 'delta',
        header: 'Change',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: row } }) => {
          const delta = movementDelta(row);
          const units = qtyUnitsOf(row);
          return (
            <div className={delta < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
              {delta > 0 ? '+' : delta < 0 ? '-' : ''}
              {showQty(Math.abs(delta), units)}
              <div className="text-[11px] text-muted-foreground font-normal">
                {showQty(row.previousStock, units)} → {showQty(row.newStock, units)}
              </div>
            </div>
          );
        },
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
      id: 'reason',
      header: 'Reason',
      meta: { className: 'text-xs text-foreground min-w-[12rem] max-w-xs', wrap: true },
      cell: ({ row: { original: row } }) => row.reason ?? '—',
    });
    return columns;
  }, [canSeeCosts]);

  if (!canAdjust) {
    return (
      <PermissionNote>
        {permissionHelp('adjust stock', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  const stockHelp = permissionHelp('read stock movements or run a stock take', currentUser?.role, [
    'tenant:pharmacy.inventory:stock',
  ]);

  return (
    <div className="space-y-6">
      <StockPageHeader
        icon={SlidersHorizontal}
        title="Stock adjustment"
        subtitle="Corrections, write-offs and expiry removals, and the physical counts that post them."
        actions={
          <>
            {tab === 'adjustments' && canStock && (
              <button
                onClick={() => {
                  if (rows.length === 0) {
                    toast.info('Nothing to export for these filters.');
                    return;
                  }
                  saveCsv(`stock-adjustments-${dateFrom}-to-${dateTo}.csv`, ledgerCsv(sorted, { includeCosts: canSeeCosts }));
                }}
                className={buttonClass.secondary}
              >
                <Download className="w-4 h-4" /> Export CSV
              </button>
            )}
            <button
              onClick={() => setIsAdding(true)}
              disabled={mustPickCounter}
              title={
                mustPickCounter
                  ? 'Pick a pharmacy in the location switcher first: an adjustment is posted at one place.'
                  : undefined
              }
              className={buttonClass.primary}
            >
              {mustPickCounter ? <Lock className="w-4 h-4" /> : <Plus className="w-4 h-4 stroke-[2.5]" />} New
              adjustment
            </button>
          </>
        }
      />

      <StockViewsNav />

      <div className="w-full sm:w-96">
        <Segmented<Tab>
          ariaLabel="Section"
          value={tab}
          onChange={showTab}
          options={[
            { value: 'adjustments', label: 'Adjustments' },
            { value: 'stock-takes', label: 'Stock takes' },
          ]}
        />
      </div>

      {!canStock ? (
        <PermissionNote>{stockHelp}</PermissionNote>
      ) : tab === 'stock-takes' ? (
        <StockTakes />
      ) : (
        <>
          <PendingAdjustments
            refreshKey={requestsKey}
            userId={currentUser?.id}
            canStock={canStock}
            onDecided={() => void load()}
          />
          <PendingBatchCorrections
            refreshKey={requestsKey}
            userId={currentUser?.id}
            canCorrect={hasAccess('CAN_CORRECT_BATCH')}
            onDecided={() => void load()}
          />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiTile label="Corrections" value={isLoading ? '—' : count(rows.length)} hint={`${formatDate(dateFrom)} – ${formatDate(dateTo)}`} />
            <KpiTile label="Units added" tone="success" value={isLoading ? '—' : `+${count(totals.added)}`} />
            <KpiTile label="Units removed" tone="danger" value={isLoading ? '—' : `−${count(totals.removed)}`} />
            <KpiTile
              label="From stock takes"
              tone="info"
              value={isLoading ? '—' : count(totals.fromCounts)}
              hint="Variances posted by an approved count"
            />
          </div>

          {byType.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {byType.map((entry) => (
                <span key={entry.type} className="px-2.5 py-1 rounded-lg border border-border bg-card tabular-nums">
                  <span className={`font-bold ${MOVEMENT_TYPE_TONE[entry.type] ?? 'text-foreground'}`}>{entry.type}</span>{' '}
                  <span className="text-muted-foreground">×{count(entry.count)}</span>
                </span>
              ))}
            </div>
          )}

          {!isComplete && (
            <Notice tone="warning">
              Only the first {count(rows.length)} corrections are shown. Narrow the dates to see the rest.
            </Notice>
          )}

          <div className="space-y-3">
            <DataTableToolbar
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search code, reference or reason…"
              filters={
                <>
                  <div className="w-full sm:w-64">
                    <ItemPicker value={item} onChange={setItem} compact />
                  </div>
                  <DataTableFilter
                    label="Adjustment type"
                    value={typeFilter}
                    onChange={(value) => setTypeFilter(value as TypeFilter)}
                    options={TYPE_OPTIONS}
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
                  {godowns.length > 0 ? (
                    <DataTableFilter
                      label="Location"
                      value={place}
                      onChange={setPlace}
                      options={placeOptions}
                      className="w-full sm:w-48"
                    />
                  ) : (
                    activePharmacyId && (
                      <label className="flex h-9 items-center gap-2 text-[13px] text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={place !== ''}
                          onChange={(event) => setPlace(event.target.checked ? `pharmacy:${activePharmacyId}` : '')}
                        />
                        This counter only
                      </label>
                    )
                  )}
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
              getRowId={(row) => row.id}
              loading={isLoading}
              loadingText="Loading corrections…"
              noun="corrections"
              total={paged.total}
              page={paged.page}
              pageSize={paged.pageSize}
              onPageChange={paged.setPage}
              onPageSizeChange={paged.setPageSize}
              sort={sort}
              onSort={onSort}
              stickyLastColumn={false}
              emptyState="No stock correction in this period."
            />
          </div>
        </>
      )}

      {isAdding && !mustPickCounter && (
        <NewAdjustmentModal
          pharmacyId={activePharmacyId}
          pharmacyName={activeBranch?.name}
          godowns={godowns}
          initialPlace={place.startsWith('warehouse:') ? place : undefined}
          onClose={() => setIsAdding(false)}
          onSaved={() => {
            setIsAdding(false);
            setRequestsKey((key) => key + 1);
            void load();
          }}
        />
      )}
    </div>
  );
}

/**
 * A hand correction to one batch - the same entry the batch register's
 * Adjust button posts, reached from an item search instead of a batch row.
 */
function NewAdjustmentModal({
  pharmacyId,
  pharmacyName,
  godowns,
  initialPlace,
  onClose,
  onSaved,
}: {
  pharmacyId?: string;
  pharmacyName?: string;
  godowns: readonly Warehouse[];
  initialPlace?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  // Where the batch is corrected: this pharmacy or, in godown mode, a godown.
  const [place, setPlace] = useState(
    initialPlace ?? (pharmacyId ? `pharmacy:${pharmacyId}` : godowns[0] ? `warehouse:${godowns[0].id}` : ''),
  );
  const target = decodeLocation(place);
  const [item, setItem] = useState<PickedItem | null>(null);
  const [batches, setBatches] = useState<MedicineBatch[]>([]);
  const [isBatchesLoading, setIsBatchesLoading] = useState(false);
  const [batchId, setBatchId] = useState('');
  const [direction, setDirection] = useState<'increase' | 'decrease'>('decrease');
  const [quantity, setQuantity] = useState('1');
  const [reasonCode, setReasonCode] = useState<AdjustmentReason>('Counting Error');
  const [notes, setNotes] = useState('');
  const selfApproval = useAdjustmentSelfApproval();
  const [isSaving, setIsSaving] = useState(false);

  const loadBatches = useCallback(async () => {
    if (!item) {
      setBatches([]);
      setBatchId('');
      return;
    }
    setIsBatchesLoading(true);
    const list = await inventoryApi.listBatches(item.id, scopeOf(decodeLocation(place)));
    setBatches(list);
    // One batch needs no choosing.
    setBatchId(list.length === 1 ? list[0].id : '');
    setIsBatchesLoading(false);
  }, [item, place]);

  useLoadEffect(loadBatches, [loadBatches]);

  const batch = batches.find((entry) => entry.id === batchId) ?? null;
  const qty = Math.trunc(Number(quantity));
  // Every batch of the picked item counts in the item's own unit.
  const unit = batch?.salesUnitLabel ?? batches[0]?.salesUnitLabel;
  const units = qtyUnitsOf(batch ?? batches[0]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!item || !batch) {
      toast.error('Choose the item and the batch being corrected.');
      return;
    }
    if (!Number.isFinite(qty) || qty < 1) {
      toast.error('Quantity must be a whole number above zero.');
      return;
    }
    if (direction === 'decrease' && qty > hereQty(batch)) {
      toast.error(`Batch ${batch.batchNo} holds ${showQty(hereQty(batch), units)} here - it cannot go below zero.`);
      return;
    }
    const reasonError = adjustmentReasonError(reasonCode, notes);
    if (reasonError) {
      toast.error(reasonError);
      return;
    }
    setIsSaving(true);
    const done = await toast.run(
      () =>
        inventoryApi.requestAdjustment({
          medicineId: item.id,
          batchId: batch.id,
          direction,
          quantity: qty,
          reasonCode,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(selfApproval ? { approveNow: true } : {}),
          ...scopeOf(target),
        }),
      { success: adjustmentSavedMessage, failure: 'Adjustment refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title="New stock adjustment"
      description={
        godowns.length > 0
          ? `Corrects one batch at a pharmacy or a godown. ${selfApproval ? 'Posted to the ledger with your reason.' : 'Stock changes once another stock manager approves it.'}`
          : `Corrects one batch at this pharmacy. ${selfApproval ? 'Posted to the ledger with your reason.' : 'Stock changes once another stock manager approves it.'}`
      }
      icon={SlidersHorizontal}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving || !batch} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
            {isSaving ? 'Saving…' : selfApproval ? 'Post adjustment' : 'Send for approval'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        {godowns.length > 0 && (
          <Field label="Adjust at" required>
            <SelectBox value={place} onChange={setPlace} aria-label="Adjust at">
              {pharmacyId && (
                <optgroup label="Pharmacies">
                  <option value={`pharmacy:${pharmacyId}`}>{pharmacyName ?? 'This pharmacy'}</option>
                </optgroup>
              )}
              <optgroup label="Godowns">
                {godowns.map((godown) => (
                  <option key={godown.id} value={`warehouse:${godown.id}`}>
                    {godown.name}
                  </option>
                ))}
              </optgroup>
            </SelectBox>
          </Field>
        )}

        <Field label="Item" required>
          <ItemPicker value={item} onChange={setItem} autoFocus />
        </Field>

        {item && (
          <Field
            label="Batch"
            required
            hint={batch ? `Expires ${formatDate(batch.expiryDate)} • ${showQty(hereQty(batch), units)} on hand here` : undefined}
          >
            {isBatchesLoading ? (
              <p className="text-xs text-muted-foreground flex items-center gap-2 h-10">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading batches…
              </p>
            ) : batches.length === 0 ? (
              <Notice tone="muted">This item has no batch here to correct. Stock is received through purchase entry.</Notice>
            ) : (
              <SelectBox value={batchId} onChange={setBatchId} aria-label="Batch">
                <option value="">Choose a batch</option>
                {batches.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.batchNo} — exp {formatDate(entry.expiryDate)} — {showQty(hereQty(entry), qtyUnitsOf(entry))} on hand
                  </option>
                ))}
              </SelectBox>
            )}
          </Field>
        )}

        <Segmented
          ariaLabel="Direction"
          options={[
            { value: 'decrease', label: 'Decrease' },
            { value: 'increase', label: 'Increase' },
          ]}
          value={direction}
          onChange={setDirection}
        />

        <Field label="Quantity" required>
          <QtyUnit unit={unit} qty={quantity}>
            <input
              required
              type="number"
              min={1}
              step={1}
              value={quantity}
              onChange={(event) => setQuantity(event.target.value)}
              className={`${inputClass} tabular-nums font-semibold`}
            />
          </QtyUnit>
        </Field>

        <AdjustmentReasonFields
          reasonCode={reasonCode}
          onReasonCode={setReasonCode}
          notes={notes}
          onNotes={setNotes}
        />

        {batch && Number.isFinite(qty) && qty > 0 && (
          <Notice tone="info">
            <span className="tabular-nums">
              Batch {batch.batchNo}: {showQty(hereQty(batch), units)} →{' '}
              {showQty(hereQty(batch) + (direction === 'increase' ? qty : -qty), units)}
            </span>
          </Notice>
        )}
      </form>
    </Modal>
  );
}

export default function StockAdjustmentsPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading adjustments…</div>}>
      <AdjustmentsScreen />
    </Suspense>
  );
}

/**
 * What a batch holds at the counter being adjusted. `availableQty` is the
 * counter's own balance when a counter is chosen; `stockQty` is the batch
 * across every location, which is what this screen wrongly showed as "here"
 * — offering to decrease stock that sat in the warehouse.
 */
/** The batch query and adjustment fields for one place. */
function scopeOf(location: { type: string; id: string } | null): Record<string, string> {
  if (!location) return {};
  return location.type === 'warehouse' ? { warehouseId: location.id } : { pharmacyId: location.id };
}

function hereQty(batch: { availableQty?: number | null; stockQty?: number | null }): number {
  return Number(batch.availableQty ?? batch.stockQty ?? 0);
}

function qtyUnitsOf(row: MedicineBatch | LedgerMovement | undefined | null): QtyUnits {
  return {
    unitsPerPack: row?.unitsPerPurchaseUnit,
    packLabel: row?.purchaseUnitLabel,
    unitLabel: row?.salesUnitLabel,
  };
}
