'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Ban, Check, ClipboardList, Eye, Loader2, Lock, Plus, Save, Search, Send } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { locationMastersApi, type Warehouse } from '@/lib/pharmacyApi';
import { inventoryStockApi } from '@/lib/api/inventoryStockApi';
import { decodeLocation, encodeLocation } from '@/lib/inventoryStock';
import { GODOWNS_GROUP, PHARMACIES_GROUP, pharmacyOptionLabel } from '@/lib/locationLabels';
import {
  canCancelStockTake,
  countPayload,
  effectiveReason,
  lineVariance,
  parseCount,
  sheetProgress,
  STOCK_TAKE_STATUS_TONE,
  stockTakeLocationName,
  VARIANCE_REASON_CODES,
  type LineEdit,
  type StockTake,
  type StockTakeLine,
  type StockTakeStatus,
} from '@/lib/inventoryStockTake';
import { count, formatDateTime, money, showQty, toNumber, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  QtyUnit,
  SelectBox,
  Toggle,
  buttonClass,
  compactInputClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { KpiTile, TableMessageRow } from '../ledger/stockViewParts';

type StatusFilter = '' | StockTakeStatus;

/** A list row: `GET stock-takes` returns the stored sheet, `updatedAt` included. */
type StockTakeRow = StockTake & { updatedAt?: string };

/** The columns the count list sorts by; it holds every row, so it sorts them here. */
type StockTakeColumn = 'code' | 'startedAt' | 'updatedAt';

const STOCK_TAKE_SORT: SortDirections<StockTakeColumn> = {
  code: 'ASC',
  startedAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_STOCK_TAKE_SORT: TableSort<StockTakeColumn> = { column: 'updatedAt', direction: 'DESC' };

function sortStockTakes(takes: readonly StockTakeRow[], sort: TableSort<StockTakeColumn>): StockTakeRow[] {
  const time = (value?: string | null) => (value ? Date.parse(value) || 0 : 0);
  const key = (take: StockTakeRow): number | string =>
    sort.column === 'code'
      ? take.code
      : sort.column === 'startedAt'
        ? time(take.startedAt)
        : time(take.updatedAt ?? take.startedAt);
  const sign = sort.direction === 'ASC' ? 1 : -1;
  return [...takes].sort((a, b) => {
    const left = key(a);
    const right = key(b);
    if (typeof left === 'string' || typeof right === 'string') {
      return sign * String(left).localeCompare(String(right), undefined, { numeric: true });
    }
    return sign * (left - right);
  });
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'Counting', label: 'Counting' },
  { value: 'Submitted', label: 'Submitted' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Cancelled', label: 'Cancelled' },
];

/**
 * Physical counts: open a sheet at one place, count it, give every variance a
 * reason, submit, and have somebody else approve - the approval is the only
 * step that moves stock. All four routes take `tenant:pharmacy.inventory:stock`.
 */
export function StockTakes() {
  const { activePharmacyId, branches, hasAccess, stockSupplyMode } = useRBAC();
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  // Godowns exist only in godown mode.
  const canSeeWarehouses = hasAccess('CAN_MANAGE_BRANCHES') && stockSupplyMode === 'godown';

  const [status, setStatus] = useState<StatusFilter>('');
  const [takes, setTakes] = useState<StockTakeRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setTakes(await inventoryStockApi.stockTakes(status));
    setIsLoading(false);
  }, [status]);

  useLoadEffect(load, [load]);

  // Only for the start dialog's picker: list rows carry their place's name.
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const loadWarehouses = useCallback(async () => {
    if (!canSeeWarehouses) return;
    setWarehouses(await locationMastersApi.warehouses());
  }, [canSeeWarehouses]);
  useLoadEffect(loadWarehouses, [loadWarehouses]);

  const [sort, setSort] = usePersistentSort('inventory.stockTakes', DEFAULT_STOCK_TAKE_SORT, STOCK_TAKE_SORT);
  const onSort = (column: string) => setSort((current) => toggleSort(current, column as StockTakeColumn, STOCK_TAKE_SORT));
  const sortedTakes = useMemo(() => sortStockTakes(takes, sort), [takes, sort]);
  const paged = usePagedRows(sortedTakes, `${status}|${sort.column}:${sort.direction}`, 10);
  const open = takes.find((take) => take.id === openId) ?? null;
  const waiting = takes.filter((take) => take.status === 'Submitted').length;
  const counting = takes.filter((take) => take.status === 'Counting').length;

  const columns = useMemo<ColumnDef<StockTakeRow>[]>(() => {
    const columns: ColumnDef<StockTakeRow>[] = [
      {
        id: 'code',
        header: 'Sheet',
        enableSorting: true,
        cell: ({ row: { original: take } }) => (
          <>
            <div className="font-semibold text-foreground tabular-nums">{take.code}</div>
            {take.rackFilter && <div className="text-[11px] text-muted-foreground">Rack {take.rackFilter}</div>}
          </>
        ),
      },
      {
        id: 'location',
        header: 'Location',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: take } }) => stockTakeLocationName(take),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: take } }) => (
          <span
            className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${
              STOCK_TAKE_STATUS_TONE[take.status] ?? 'bg-muted text-foreground border-border'
            }`}
          >
            {take.status}
          </span>
        ),
      },
      {
        id: 'startedAt',
        header: 'Started',
        enableSorting: true,
        meta: { className: 'text-xs text-muted-foreground tabular-nums' },
        cell: ({ row: { original: take } }) => formatDateTime(take.startedAt),
      },
      {
        id: 'decided',
        header: 'Submitted / approved',
        meta: { className: 'text-xs text-muted-foreground tabular-nums' },
        cell: ({ row: { original: take } }) =>
          take.approvedAt
            ? `Approved ${formatDateTime(take.approvedAt)}`
            : take.submittedAt
              ? `Submitted ${formatDateTime(take.submittedAt)}`
              : '—',
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'varianceValue',
        header: 'Variance value',
        meta: { align: 'right', className: 'tabular-nums font-bold' },
        cell: ({ row: { original: take } }) => {
          const variance = toNumber(take.varianceValue);
          return (
            <span
              className={
                variance < 0 ? 'text-danger-emphasis' : variance > 0 ? 'text-success-emphasis' : 'text-muted-foreground'
              }
            >
              {take.varianceValue === undefined || take.varianceValue === null ? '—' : money(variance)}
            </span>
          );
        },
      });
    }
    columns.push(
      dateModifiedColumn<StockTakeRow>((take) => take.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: take } }) => (
          <button onClick={() => setOpenId(take.id)} className={smallButtonClass.secondary}>
            <Eye className="w-3.5 h-3.5" />
            {take.status === 'Counting' ? 'Count' : take.status === 'Submitted' ? 'Review' : 'Open'}
          </button>
        ),
      },
    );
    return columns;
  }, [canSeeCosts]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiTile label="Being counted" tone="info" value={isLoading ? '—' : count(counting)} hint="Sheets still open" />
        <KpiTile
          label="Awaiting approval"
          tone="warning"
          value={isLoading ? '—' : count(waiting)}
          hint="Approved by someone other than the counter"
        />
        <KpiTile label="Sheets listed" value={isLoading ? '—' : count(takes.length)} hint="Newest 100" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <DataTableFilter
              label="Status"
              value={status}
              onChange={(value) => setStatus(value as StatusFilter)}
              options={STATUS_OPTIONS}
            />
          }
          isFiltered={status !== ''}
          onReset={() => setStatus('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <button onClick={() => setIsStarting(true)} className={buttonClass.primary}>
              <Plus className="w-4 h-4 stroke-[2.5]" /> Start a count
            </button>
          }
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(take) => take.id}
          loading={isLoading}
          loadingText="Loading counts…"
          noun="counts"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={status ? `No ${status.toLowerCase()} count.` : 'No stock take yet. Start one to count a shelf.'}
        />
      </div>

      {isStarting && (
        <StartStockTakeModal
          defaultLocation={activePharmacyId ? encodeLocation({ type: 'pharmacy', id: activePharmacyId }) : ''}
          counters={branches}
          warehouses={warehouses}
          onClose={() => setIsStarting(false)}
          onStarted={async (take) => {
            setIsStarting(false);
            await load();
            setOpenId(take.id);
          }}
        />
      )}

      {openId && (
        <StockTakeSheet
          id={openId}
          locationLabel={open ? stockTakeLocationName(open) : ''}
          canSeeCosts={canSeeCosts}
          onClose={() => setOpenId(null)}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}

function StartStockTakeModal({
  defaultLocation,
  counters,
  warehouses,
  onClose,
  onStarted,
}: {
  defaultLocation: string;
  counters: ReadonlyArray<{ id: string; name: string; stockMode?: 'independent' | 'hub' | 'fed' }>;
  warehouses: readonly Warehouse[];
  onClose: () => void;
  onStarted: (take: StockTake) => Promise<void>;
}) {
  const toast = useToast();
  const { usesCounters, stockSupplyMode } = useRBAC();
  const [location, setLocation] = useState(defaultLocation);
  const [rackFilter, setRackFilter] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // A single-pharmacy clinic counts its whole shelf (the API reads its batch
  // totals); a warehouse left over from multiple pharmacies is not offered.
  const hasPlaces = usesCounters && (counters.length > 0 || warehouses.length > 0);

  const start = async () => {
    const place = usesCounters ? decodeLocation(location) : null;
    // With counters in use the sheet must name its place: without one the API
    // snapshots every location's stock into one sheet and approves it nowhere.
    if (usesCounters && !place) {
      toast.error('Choose the counter or warehouse being counted.');
      return;
    }
    setIsSaving(true);
    const take = await toast.run(
      () =>
        inventoryStockApi.startStockTake({
          ...(place?.type === 'pharmacy' ? { pharmacyId: place.id } : {}),
          ...(place?.type === 'warehouse' ? { warehouseId: place.id } : {}),
          ...(rackFilter.trim() ? { rackFilter: rackFilter.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      {
        success: (created) => `${created.code} opened with ${count(created.lines?.length ?? 0)} lines to count.`,
        failure: 'Could not start the count.',
      },
    );
    setIsSaving(false);
    if (take) await onStarted(take);
  };

  return (
    <Modal
      title="Start a stock take"
      description="System quantities are frozen as the sheet opens; a sale during the count shows as a variance."
      icon={ClipboardList}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="button" onClick={() => void start()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Open the sheet
          </button>
        </>
      }
    >
      <FormGrid columns={2}>
        {hasPlaces ? (
          <Field label="Location" required={usesCounters} span={2}>
            <SelectBox value={location} onChange={setLocation} aria-label="Location">
              <option value="">Choose a location</option>
              {counters.length > 0 && (
                <optgroup label={PHARMACIES_GROUP}>
                  {counters.map((counter) => (
                    <option key={counter.id} value={encodeLocation({ type: 'pharmacy', id: counter.id })}>
                      {pharmacyOptionLabel(counter, stockSupplyMode)}
                    </option>
                  ))}
                </optgroup>
              )}
              {warehouses.length > 0 && (
                <optgroup label={GODOWNS_GROUP}>
                  {warehouses.map((warehouse) => (
                    <option key={warehouse.id} value={encodeLocation({ type: 'warehouse', id: warehouse.id })}>
                      {warehouse.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </SelectBox>
          </Field>
        ) : (
          <div className="sm:col-span-2">
            <Notice tone="muted">The whole pharmacy&apos;s stock goes on the sheet.</Notice>
          </div>
        )}
        <Field label="Rack" hint="Only items whose rack starts with this. Leave empty for everything.">
          <input
            value={rackFilter}
            onChange={(event) => setRackFilter(event.target.value)}
            placeholder="A1"
            maxLength={80}
            className={inputClass}
          />
        </Field>
        <Field label="Notes" span={2}>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={2000}
            placeholder="Who is counting, which shelves…"
            className={textareaClass}
          />
        </Field>
      </FormGrid>
    </Modal>
  );
}

/** One count sheet: enter counts and reasons, submit, approve. */
function StockTakeSheet({
  id,
  locationLabel,
  canSeeCosts,
  onClose,
  onChanged,
}: {
  id: string;
  locationLabel: string;
  canSeeCosts: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const { currentUser } = useRBAC();
  const [take, setTake] = useState<StockTake | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, LineEdit>>({});
  const [search, setSearch] = useState('');
  const [onlyVariances, setOnlyVariances] = useState(false);
  const [busy, setBusy] = useState<'save' | 'submit' | 'approve' | 'cancel' | null>(null);

  const load = useCallback(async () => {
    try {
      setTake(await inventoryStockApi.stockTake(id));
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not open the count.');
    }
  }, [id]);

  useLoadEffect(load, [load]);

  const lines = useMemo(() => take?.lines ?? [], [take]);
  const isCounting = take?.status === 'Counting';
  const progress = useMemo(() => sheetProgress(lines, edits), [lines, edits]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return lines
      .filter((line) => {
        if (onlyVariances) {
          const variance = lineVariance(line, edits[line.id]);
          if (!variance) return false;
        }
        if (!term) return true;
        return [line.medicineName, line.batchNo, line.rackLocation]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(term));
      })
      .sort(
        (a, b) =>
          (a.rackLocation ?? '').localeCompare(b.rackLocation ?? '') || a.medicineName.localeCompare(b.medicineName),
      );
  }, [lines, edits, search, onlyVariances]);
  const paged = usePagedRows(shown, `${search}|${onlyVariances}`, 25);

  const edit = (lineId: string, patch: LineEdit) =>
    setEdits((current) => ({ ...current, [lineId]: { ...current[lineId], ...patch } }));

  const save = async (submit: boolean) => {
    if (!take) return;
    if (progress.invalid > 0) {
      toast.error(`${count(progress.invalid)} count(s) are not whole numbers.`);
      return;
    }
    if (submit && progress.unexplained > 0) {
      toast.error(`${count(progress.unexplained)} variance line(s) need a reason before the sheet can go in.`);
      return;
    }
    const payload = countPayload(lines, edits, { allCounted: submit });
    if (payload.length === 0) {
      toast.info(submit ? 'Count at least one line before submitting.' : 'Nothing new to save.');
      return;
    }
    if (
      submit &&
      progress.uncounted > 0 &&
      !window.confirm(
        `${count(progress.uncounted)} line(s) are not counted and will be taken as matching the system. Submit anyway?`,
      )
    ) {
      return;
    }
    setBusy(submit ? 'submit' : 'save');
    const saved = await toast.run(() => inventoryStockApi.recordStockTakeCounts(take.id, { lines: payload, submit }), {
      success: submit ? 'Submitted for approval.' : 'Counts saved.',
      failure: 'Could not save the counts.',
    });
    setBusy(null);
    if (saved) {
      setEdits({});
      await load();
      onChanged();
    }
  };

  const approve = async () => {
    if (!take) return;
    if (!window.confirm(`Approve ${take.code}? Every variance on it is posted to stock as an adjustment.`)) return;
    setBusy('approve');
    const approved = await toast.run(() => inventoryStockApi.approveStockTake(take.id), {
      success: 'Approved - variances posted to stock.',
      failure: 'Could not approve.',
    });
    setBusy(null);
    if (approved) {
      await load();
      onChanged();
    }
  };

  const cancelSheet = async () => {
    if (!take) return;
    const reason = window.prompt(
      `Cancel ${take.code}? Nothing moves in stock and the lines stay on record. Why is it being cancelled? (optional)`,
      '',
    );
    // `null` is the prompt's own Cancel: the sheet stays as it is.
    if (reason === null) return;
    setBusy('cancel');
    const cancelled = await toast.run(() => inventoryStockApi.cancelStockTake(take.id, reason.slice(0, 500)), {
      success: `${take.code} cancelled.`,
      failure: 'Could not cancel the count.',
    });
    setBusy(null);
    if (cancelled) {
      setEdits({});
      await load();
      onChanged();
    }
  };

  const isOwnCount = Boolean(take && currentUser && take.countedByUserId === currentUser.id);
  const dirty = Object.keys(edits).length > 0;

  return (
    <Modal
      title={take ? `Stock take ${take.code}` : 'Stock take'}
      description={
        take ? (
          <span>
            {locationLabel}
            {take.rackFilter ? ` • rack ${take.rackFilter}` : ''} • {take.status} • started{' '}
            {formatDateTime(take.startedAt)}
          </span>
        ) : undefined
      }
      icon={ClipboardList}
      size="full"
      onClose={() => {
        if (dirty && !window.confirm('Close without saving the counts typed here?')) return;
        onClose();
      }}
      bodyClassName="space-y-4"
      footer={
        take && (
          <>
            {canCancelStockTake(take.status) && (
              <button
                type="button"
                onClick={() => void cancelSheet()}
                disabled={busy !== null}
                className={buttonClass.ghost}
              >
                {busy === 'cancel' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ban className="w-4 h-4" />}
                Cancel count
              </button>
            )}
            {isCounting && (
              <>
                <button
                  type="button"
                  onClick={() => void save(false)}
                  disabled={busy !== null || !dirty}
                  className={buttonClass.secondary}
                >
                  {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save counts
                </button>
                <button
                  type="button"
                  onClick={() => void save(true)}
                  disabled={busy !== null}
                  className={buttonClass.primary}
                >
                  {busy === 'submit' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Submit for approval
                </button>
              </>
            )}
            {take.status === 'Submitted' && (
              <button
                type="button"
                onClick={() => void approve()}
                disabled={busy !== null}
                className={buttonClass.primary}
              >
                {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Approve &amp; post
              </button>
            )}
          </>
        )
      }
    >
      {loadError ? (
        <Notice tone="danger">{loadError}</Notice>
      ) : !take ? (
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Opening the sheet…
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiTile label="Counted" value={`${count(progress.counted)} / ${count(progress.total)}`} hint={`${count(progress.uncounted)} still to count`} />
            <KpiTile label="Lines with variance" tone="warning" value={count(progress.withVariance)} hint={`${count(progress.unexplained)} without a reason`} />
            <KpiTile
              label="Variance units"
              tone={progress.varianceQty < 0 ? 'danger' : 'foreground'}
              value={`${progress.varianceQty > 0 ? '+' : ''}${count(progress.varianceQty)}`}
            />
            <KpiTile
              label="Variance value"
              tone={(progress.varianceValue ?? 0) < 0 ? 'danger' : 'foreground'}
              value={
                canSeeCosts ? (
                  progress.varianceValue === undefined ? '—' : money(progress.varianceValue)
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground text-base">
                    <Lock className="w-4 h-4" /> Hidden
                  </span>
                )
              }
              hint={canSeeCosts ? 'At each batch’s purchase price' : 'Needs the costs permission'}
            />
          </div>

          {take.status === 'Submitted' && isOwnCount && (
            <Notice tone="warning">
              You counted this sheet, so someone else has to approve it - a count cannot both find and absorb a
              discrepancy.
            </Notice>
          )}
          {take.status === 'Approved' && (
            <Notice tone="success">Approved {formatDateTime(take.approvedAt)}. Its variances are in the stock ledger.</Notice>
          )}
          {take.status === 'Cancelled' && (
            <Notice tone="muted">This count was cancelled. Nothing on it was posted to stock.</Notice>
          )}
          {take.notes && <Notice tone="muted">{take.notes}</Notice>}

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-56">
              <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find an item, batch or rack…"
                aria-label="Search the sheet"
                className={`${inputClass} pl-9`}
              />
            </div>
            <Toggle label="Only variances" on={onlyVariances} onChange={setOnlyVariances} />
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-muted text-xs text-muted-foreground font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Item</th>
                  <th className="py-2.5 px-3">Batch</th>
                  <th className="py-2.5 px-3">Rack</th>
                  <th className="py-2.5 px-3 text-right">System</th>
                  <th className="py-2.5 px-3 text-right w-36">Counted</th>
                  <th className="py-2.5 px-3 text-right">Variance</th>
                  <th className="py-2.5 px-3 w-44">Reason</th>
                  <th className="py-2.5 px-3 w-56">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
                {paged.pageRows.length === 0 ? (
                  <TableMessageRow
                    colSpan={8}
                    isLoading={false}
                    empty={lines.length === 0 ? 'This sheet has no lines - nothing was in stock there.' : 'No line matches.'}
                  />
                ) : (
                  paged.pageRows.map((line) => {
                    const lineEdit = edits[line.id];
                    const variance = lineVariance(line, lineEdit);
                    const invalid = parseCount(lineEdit?.counted) === null;
                    const reason = effectiveReason(line, lineEdit);
                    const needsReason = variance !== null && variance !== 0 && !reason;
                    return (
                      <tr key={line.id} className="hover:bg-muted/50">
                        <td className="py-2 px-3 font-semibold">{line.medicineName}</td>
                        <td className="py-2 px-3 tabular-nums text-xs">{line.batchNo || '—'}</td>
                        <td className="py-2 px-3 text-xs text-muted-foreground">{line.rackLocation ?? '—'}</td>
                        <td className="py-2 px-3 text-right tabular-nums whitespace-nowrap">
                          {showQty(line.systemQty, lineUnits(line))}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {isCounting ? (
                            <QtyUnit
                              unit={line.salesUnitLabel}
                              qty={lineEdit?.counted ?? (line.countedQty === null ? '' : line.countedQty)}
                            >
                              <input
                                inputMode="numeric"
                                value={lineEdit?.counted ?? (line.countedQty === null ? '' : String(line.countedQty))}
                                onChange={(event) => edit(line.id, { counted: event.target.value })}
                                aria-label={`Counted ${line.medicineName} ${line.batchNo}`}
                                aria-invalid={invalid || undefined}
                                className={`${compactInputClass} text-right tabular-nums ${invalid ? 'border-danger' : ''}`}
                              />
                            </QtyUnit>
                          ) : (
                            <span className="tabular-nums">
                              {line.countedQty === null ? '—' : showQty(line.countedQty, lineUnits(line))}
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2 px-3 text-right tabular-nums font-bold whitespace-nowrap ${
                            variance === null || variance === 0
                              ? 'text-muted-foreground'
                              : variance < 0
                                ? 'text-danger-emphasis'
                                : 'text-success-emphasis'
                          }`}
                        >
                          {variance === null ? '—' : `${variance > 0 ? '+' : variance < 0 ? '-' : ''}${showQty(Math.abs(variance), lineUnits(line))}`}
                          {canSeeCosts && variance !== null && variance !== 0 && line.unitCost !== undefined && (
                            <div className="text-[11px] font-normal text-muted-foreground">
                              {money(variance * toNumber(line.unitCost))}
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isCounting ? (
                            <SelectBox
                              compact
                              value={reason ?? ''}
                              onChange={(value) => edit(line.id, { reasonCode: value })}
                              aria-label={`Reason for ${line.medicineName}`}
                              className={needsReason ? 'border-warning' : ''}
                            >
                              <option value="">{needsReason ? 'Reason needed' : '—'}</option>
                              {VARIANCE_REASON_CODES.map((code) => (
                                <option key={code} value={code}>
                                  {code}
                                </option>
                              ))}
                            </SelectBox>
                          ) : (
                            <span className="text-xs">{line.reasonCode ?? '—'}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isCounting ? (
                            <input
                              value={lineEdit?.notes ?? line.notes ?? ''}
                              onChange={(event) => edit(line.id, { notes: event.target.value })}
                              maxLength={500}
                              aria-label={`Notes for ${line.medicineName}`}
                              className={compactInputClass}
                            />
                          ) : (
                            <span className="text-xs text-muted-foreground">{line.notes ?? '—'}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Pagination
            page={paged.page}
            pageSize={paged.pageSize}
            total={paged.total}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            noun="lines"
            className="px-0 pb-0"
          />
        </>
      )}
    </Modal>
  );
}

function lineUnits(line: StockTakeLine): QtyUnits {
  return { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel };
}
