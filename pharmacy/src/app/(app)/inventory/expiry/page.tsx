'use client';

import React, { Suspense, useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Loader2,
  Lock,
  Printer,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { returnsApi, type BatchRegister, type BatchRegisterRow } from '@/lib/pharmacyApi';
import {
  stockCareApi,
  WRITE_OFF_REASONS,
  WRITE_OFF_STATUSES,
  type PickingSheet,
  type QuarantineRunResult,
  type WriteOffReason,
  type WriteOffRow,
} from '@/lib/api/stockCareApi';
import {
  atRiskTotals,
  bucketCards,
  defaultWriteOffReason,
  expiryBucketLabel,
  expiryBucketTone,
  groupPickingRows,
  isExpiryBucket,
  pickingSheetHtml,
  sortRows,
  TONE_BADGE,
  writeOffDecision,
  writeOffProblem,
  type ExpiryBucketKey,
} from '@/lib/stockCare';
import {
  clampDays,
  count,
  expiryTone,
  formatDate,
  formatDateTime,
  formatExpiry,
  money,
  moneyWhole,
  showQty,
} from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { printHtml } from '@/lib/printHtml';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Field, FormGrid, Modal, Notice, QtyUnit, SelectBox, buttonClass, inputClass, smallButtonClass, textareaClass } from '@/components/ui/form';

/** The register row as the API sends it; the supplier is on it but not on the shared type. */
type ExpiryRow = BatchRegisterRow & { supplierName?: string | null };

/**
 * One request is enough for a loss review: the register caps a page at 2,000
 * batches, and sorting only the page in hand would order 25 rows while the
 * header claimed the whole list was sorted.
 */
const REGISTER_LIMIT = 2000;

type BatchColumn = 'medicineName' | 'expiryDate' | 'stockQty' | 'stockValue' | 'status' | 'updatedAt';
const BATCH_DIRECTIONS: SortDirections<BatchColumn> = {
  medicineName: 'ASC',
  expiryDate: 'ASC',
  stockQty: 'DESC',
  stockValue: 'DESC',
  status: 'ASC',
  updatedAt: 'DESC',
};

type WriteOffColumn = 'requestedAt' | 'medicineName' | 'quantity' | 'totalCost' | 'status' | 'updatedAt';
const WRITE_OFF_DIRECTIONS: SortDirections<WriteOffColumn> = {
  requestedAt: 'DESC',
  medicineName: 'ASC',
  quantity: 'DESC',
  totalCost: 'DESC',
  status: 'ASC',
  updatedAt: 'DESC',
};

const WRITE_OFF_TONE: Record<string, string> = {
  Pending: TONE_BADGE.warning,
  Approved: TONE_BADGE.success,
  Rejected: TONE_BADGE.muted,
};

const WRITE_OFF_STATUS_OPTIONS = [
  { value: 'all', label: 'Every status' },
  ...WRITE_OFF_STATUSES.map((status) => ({ value: status, label: status })),
];

const EMPTY_REGISTER: BatchRegister = { rows: [], summary: [], totalCount: 0, truncated: false };

type Tab = 'batches' | 'write-offs';

/**
 * Expiry — what is running out of date, what to pull off the shelf, and what
 * has been written off.
 *
 * The buckets are the register's own (expired, 30/60/90/180 days), counted
 * over every batch at the counter in view rather than the rows on screen, so
 * the value at risk never understates. The picking sheet and quarantine run
 * are the two actions an expiry sweep ends in; write-offs are requested here
 * and approved on Returns, by someone else.
 */
function ExpiryScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { activePharmacyId, activeBranch, currentUser, hasAccess } = useRBAC();

  // GET batches and GET write-offs take expiry or stock (controller L1249, L1932).
  const canView = hasAccess('CAN_MANAGE_INVENTORY');
  // Picking sheet, quarantine run and a write-off request take expiry alone
  // (controller L1118, L1917, L1954).
  const canExpiry = hasAccess('CAN_HANDLE_EXPIRY');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const expiryHelp = permissionHelp('print the picking sheet, run quarantine or request a write-off', currentUser?.role, [
    'tenant:pharmacy.inventory:expiry',
  ]);

  const bucketParam = searchParams.get('bucket');
  const bucket: ExpiryBucketKey | 'all' = isExpiryBucket(bucketParam) ? bucketParam : 'all';
  const tab: Tab = searchParams.get('tab') === 'write-offs' ? 'write-offs' : 'batches';
  const replaceQuery = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) params.delete(key);
      else params.set(key, value);
    }
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const scope = useMemo(() => (activePharmacyId ? { pharmacyId: activePharmacyId } : {}), [activePharmacyId]);

  // --- bucket totals: over everything, whatever bucket the table shows -----
  const [totals, setTotals] = useState<BatchRegister>(EMPTY_REGISTER);
  const [register, setRegister] = useState<BatchRegister>(EMPTY_REGISTER);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    const term = search.trim() || undefined;
    try {
      const [allBuckets, rows] = await Promise.all([
        // `limit: 1` — the summary is computed over every match regardless of
        // the limit, and a bucket filter would zero the other buckets.
        stockCareApi.batchRegister({ ...scope, search: term, limit: 1 }),
        stockCareApi.batchRegister({
          ...scope,
          search: term,
          bucket: bucket !== 'all' ? bucket : undefined,
          limit: REGISTER_LIMIT,
        }),
      ]);
      setTotals(allBuckets ?? EMPTY_REGISTER);
      setRegister(rows ?? EMPTY_REGISTER);
    } catch (error) {
      setTotals(EMPTY_REGISTER);
      setRegister(EMPTY_REGISTER);
      setLoadError(error instanceof Error ? error.message : 'Could not load the batch register.');
    } finally {
      setIsLoading(false);
    }
  }, [canView, scope, search, bucket]);

  // `version` reloads after a write without changing the filters.
  useDebouncedLoadEffect(load, [load, version], 250);

  const cards = useMemo(() => bucketCards(totals.summary), [totals.summary]);
  const atRisk = useMemo(() => atRiskTotals(cards), [cards]);

  const [batchSort, setBatchSort] = usePersistentSort<BatchColumn>(
    'inventory.expiry.batches',
    { column: 'updatedAt', direction: 'DESC' },
    BATCH_DIRECTIONS,
  );
  const sortedBatches = useMemo(
    () => sortRows(register.rows as ExpiryRow[], (row) => row[batchSort.column], batchSort.direction),
    [register.rows, batchSort],
  );
  const batchPage = usePagedRows(
    sortedBatches,
    `${activePharmacyId ?? ''}|${search.trim()}|${bucket}|${batchSort.column}:${batchSort.direction}`,
  );

  // --- write-offs ---------------------------------------------------------
  const [writeOffs, setWriteOffs] = useState<WriteOffRow[]>([]);
  const [writeOffStatus, setWriteOffStatus] = useState<string>('all');
  const [isWriteOffsLoading, setIsWriteOffsLoading] = useState(false);
  const [writeOffError, setWriteOffError] = useState<string | null>(null);

  const loadWriteOffs = useCallback(async () => {
    if (!canView || tab !== 'write-offs') return;
    setIsWriteOffsLoading(true);
    setWriteOffError(null);
    try {
      setWriteOffs(await stockCareApi.writeOffs(writeOffStatus === 'all' ? {} : { status: writeOffStatus }));
    } catch (error) {
      setWriteOffs([]);
      setWriteOffError(error instanceof Error ? error.message : 'Could not load write-offs.');
    } finally {
      setIsWriteOffsLoading(false);
    }
  }, [canView, tab, writeOffStatus]);

  useLoadEffect(loadWriteOffs, [loadWriteOffs, version]);

  // Who approves: another stock manager, or the caller in a one-person pharmacy.
  const [selfApproval, setSelfApproval] = useState(false);
  const loadApprovalRule = useCallback(async () => {
    if (!canView || tab !== 'write-offs') return;
    setSelfApproval((await returnsApi.writeOffApprovalRule()).selfApproval);
  }, [canView, tab]);
  useLoadEffect(loadApprovalRule, [loadApprovalRule]);

  const [writeOffSort, setWriteOffSort] = usePersistentSort<WriteOffColumn>(
    'inventory.expiry.writeOffs',
    { column: 'updatedAt', direction: 'DESC' },
    WRITE_OFF_DIRECTIONS,
  );
  const sortedWriteOffs = useMemo(
    () => sortRows(writeOffs, (row) => row[writeOffSort.column], writeOffSort.direction),
    [writeOffs, writeOffSort],
  );
  const writeOffPage = usePagedRows(sortedWriteOffs, `${writeOffStatus}|${writeOffSort.column}:${writeOffSort.direction}`);

  // --- actions --------------------------------------------------------------
  const [writingOff, setWritingOff] = useState<ExpiryRow | null>(null);
  const [isPickingOpen, setIsPickingOpen] = useState(false);
  const [isQuarantineOpen, setIsQuarantineOpen] = useState(false);

  const bucketOptions = useMemo(
    () => [{ value: 'all', label: 'Every bucket' }, ...cards.map((card) => ({ value: card.key, label: card.label }))],
    [cards],
  );

  const isFiltered = tab === 'batches' ? search.trim() !== '' || bucket !== 'all' : writeOffStatus !== 'all';
  const resetFilters = () => {
    setSearch('');
    setWriteOffStatus('all');
    if (bucket !== 'all') replaceQuery({ bucket: null });
  };

  const batchColumns = useMemo<ColumnDef<ExpiryRow>[]>(() => {
    const columns: ColumnDef<ExpiryRow>[] = [
      {
        id: 'medicineName',
        header: 'Medicine',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.medicineName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {row.medicineCode}
              {row.strength ? ` • ${row.strength}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'expiryDate',
        header: 'Batch & expiry',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{row.batchNo}</div>
            <div className="text-muted-foreground mt-0.5">
              {formatDate(row.expiryDate)} ·{' '}
              <span className={row.daysToExpiry <= 30 ? 'text-danger-emphasis font-bold' : ''}>
                {expiryTone(row.daysToExpiry).label}
              </span>
            </div>
          </>
        ),
      },
      {
        id: 'bucket',
        header: 'Bucket',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${TONE_BADGE[expiryBucketTone(row.bucket)]}`}>
            {expiryBucketLabel(row.bucket)}
          </span>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <span className={row.status === 'Quarantined' ? 'font-bold text-danger-emphasis' : 'text-muted-foreground'}>
            {row.status}
          </span>
        ),
      },
      {
        id: 'supplier',
        header: 'Supplier',
        meta: {
          headerClassName: 'hidden lg:table-cell',
          className: 'text-xs text-muted-foreground hidden lg:table-cell',
        },
        cell: ({ row: { original: row } }) => row.supplierName ?? '—',
      },
      {
        id: 'stockQty',
        header: 'Stock',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'stockValue',
        header: 'Value',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-info-emphasis' },
        cell: ({ row: { original: row } }) => (row.stockValue === undefined ? '—' : money(row.stockValue)),
      });
    }
    columns.push(dateModifiedColumn<ExpiryRow>((row) => row.updatedAt, { sortable: true }));
    // A write-off request takes expiry alone; without it the column would be
    // empty, so it is left out.
    if (canExpiry) {
      columns.push({
        // One action, so it stays a button.
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <button onClick={() => setWritingOff(row)} className={smallButtonClass.secondary}>
            <Trash2 className="w-3.5 h-3.5 text-danger-emphasis" /> Write off
          </button>
        ),
      });
    }
    return columns;
  }, [canSeeCosts, canExpiry]);

  const writeOffColumns = useMemo<ColumnDef<WriteOffRow>[]>(() => {
    const columns: ColumnDef<WriteOffRow>[] = [
      {
        id: 'requestedAt',
        header: 'Requested',
        enableSorting: true,
        meta: { className: 'text-xs align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold text-foreground tabular-nums">{row.code}</div>
            <div className="text-muted-foreground">{formatDateTime(row.requestedAt)}</div>
            <div className="text-muted-foreground">{row.requestedByName ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'medicineName',
        header: 'Medicine & batch',
        enableSorting: true,
        meta: { className: 'align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.medicineName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">
              {row.batchNo} · exp {formatExpiry(row.expiryDate)}
            </div>
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => showQty(row.quantity, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
    ];
    if (canSeeCosts) {
      columns.push({
        id: 'totalCost',
        header: 'Cost',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top tabular-nums text-info-emphasis' },
        cell: ({ row: { original: row } }) => (row.totalCost === undefined ? '—' : money(row.totalCost)),
      });
    }
    columns.push(
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'align-top text-xs min-w-[10rem]', wrap: true },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground">{row.reason}</div>
            {row.notes && <div className="text-muted-foreground line-clamp-2 max-w-[16rem]">{row.notes}</div>}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: row } }) => (
          <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${WRITE_OFF_TONE[row.status] ?? TONE_BADGE.muted}`}>
            {row.status}
          </span>
        ),
      },
      {
        id: 'decided',
        header: 'Decided',
        meta: {
          headerClassName: 'hidden lg:table-cell',
          className: 'align-top text-xs text-muted-foreground hidden lg:table-cell',
        },
        cell: ({ row: { original: row } }) => {
          const decision = writeOffDecision(row);
          return decision ? (
            <>
              <div>{decision.by ?? '—'}</div>
              {decision.at && <div>{formatDateTime(decision.at)}</div>}
              {decision.reason && <div className="text-danger-emphasis">{decision.reason}</div>}
            </>
          ) : (
            '—'
          );
        },
      },
      dateModifiedColumn<WriteOffRow>((row) => row.updatedAt, { sortable: true }),
    );
    return columns;
  }, [canSeeCosts]);

  if (!canView) {
    return (
      <PermissionNote>
        {permissionHelp('open the expiry register', currentUser?.role, [
          'tenant:pharmacy.inventory:expiry',
          'tenant:pharmacy.inventory:stock',
        ])}
      </PermissionNote>
    );
  }

  const scopeLabel = activePharmacyId ? activeBranch.name : 'all locations';

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-warning/10 border border-warning/30 rounded-xl text-warning-emphasis">
            <CalendarClock className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Expiry</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Batches by nearness to expiry at {scopeLabel}, the shelf sweep, and the write-off trail.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsPickingOpen(true)}
            disabled={!canExpiry}
            title={canExpiry ? undefined : expiryHelp}
            className={buttonClass.secondary}
          >
            {canExpiry ? <ClipboardList className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Picking sheet
          </button>
          <button
            onClick={() => setIsQuarantineOpen(true)}
            disabled={!canExpiry}
            title={canExpiry ? undefined : expiryHelp}
            className={buttonClass.primary}
          >
            {canExpiry ? <ShieldAlert className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Run quarantine
          </button>
        </div>
      </div>

      {!canExpiry && <PermissionNote>{expiryHelp}</PermissionNote>}

      {/* Buckets — a click filters the table to that bucket. */}
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-[11px] font-bold text-muted-foreground">
            {canSeeCosts ? 'Value at risk by expiry bucket (at cost)' : 'Stock at risk by expiry bucket'}
          </div>
          <div className="text-xs text-muted-foreground tabular-nums">
            At risk: <span className="font-bold text-foreground">{count(atRisk.batchCount)}</span> batches
            {canSeeCosts && atRisk.stockValue !== undefined && (
              <>
                {' '}·{' '}
                <span className="font-bold text-danger-emphasis">{moneyWhole(atRisk.stockValue)}</span>
              </>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          {cards.map((card) => {
            const selected = bucket === card.key;
            return (
              <button
                key={card.key}
                type="button"
                aria-pressed={selected}
                onClick={() => replaceQuery({ bucket: selected ? null : card.key, tab: null })}
                className={`text-left p-3 rounded-xl border transition-all ${
                  selected ? 'border-primary ring-2 ring-primary/20 bg-primary/5' : 'border-border bg-background hover:border-muted-foreground/40'
                }`}
              >
                <span className={`inline-block px-1.5 py-0.5 rounded-sm border text-[11px] font-black ${TONE_BADGE[card.tone]}`}>
                  {card.label}
                </span>
                <div className="tabular-nums font-black text-foreground mt-1.5 text-sm">
                  {canSeeCosts && card.stockValue !== undefined
                    ? moneyWhole(card.stockValue)
                    : `${count(card.batchCount)} batches`}
                </div>
                {/* Different items' quantities add up to nothing, so the card
                    counts batches, not units. */}
                {canSeeCosts && card.stockValue !== undefined && (
                  <div className="text-[11px] text-muted-foreground tabular-nums">{count(card.batchCount)} batches</div>
                )}
                <div className="text-[11px] text-muted-foreground mt-0.5">{card.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={tab === 'batches' ? search : undefined}
          onSearchChange={tab === 'batches' ? setSearch : undefined}
          searchPlaceholder="Medicine, code or batch number…"
          filters={
            <>
              <div
                role="tablist"
                aria-label="Expiry view"
                className="order-first flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border text-xs shrink-0"
              >
                {(
                  [
                    ['batches', 'Batches'],
                    ['write-offs', 'Write-offs'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => replaceQuery({ tab: key === 'write-offs' ? key : null })}
                    className={`h-full px-3 rounded-md text-xs font-bold transition-all ${
                      tab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {tab === 'batches' ? (
                <DataTableFilter
                  label="Bucket"
                  value={bucket}
                  onChange={(value) => replaceQuery({ bucket: value === 'all' ? null : value })}
                  options={bucketOptions}
                  className="w-full sm:w-48"
                />
              ) : (
                <DataTableFilter
                  label="Write-off status"
                  value={writeOffStatus}
                  onChange={setWriteOffStatus}
                  options={WRITE_OFF_STATUS_OPTIONS}
                />
              )}
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => setVersion((value) => value + 1)}
          isRefreshing={tab === 'batches' ? isLoading : isWriteOffsLoading}
        />

        {tab === 'batches' && (
          <>
            {register.totalCount > register.rows.length && (
              <Notice tone="warning">
                Showing the {count(register.rows.length)} nearest-expiry batches of {count(register.totalCount)}. Pick a
                bucket or search to narrow the list.
              </Notice>
            )}
            {loadError && <Notice tone="danger">{loadError}</Notice>}
            <DataTable
              columns={batchColumns}
              data={batchPage.pageRows}
              getRowId={(row) => row.id}
              loading={isLoading}
              loadingText="Loading batches…"
              noun="batches"
              total={batchPage.total}
              page={batchPage.page}
              pageSize={batchPage.pageSize}
              onPageChange={batchPage.setPage}
              onPageSizeChange={batchPage.setPageSize}
              sort={batchSort}
              onSort={(column) =>
                setBatchSort((current) => toggleSort(current, column as BatchColumn, BATCH_DIRECTIONS))
              }
              emptyState={
                bucket !== 'all'
                  ? `No batch in stock is ${expiryBucketLabel(bucket).toLowerCase()} here.`
                  : 'No batches in stock match this search.'
              }
            />
          </>
        )}

        {tab === 'write-offs' && (
          <>
            <Notice tone="info">
              Stock is removed only after a write-off is approved.{' '}
              {selfApproval
                ? 'You can approve your own write-offs.'
                : 'Another pharmacy user with Manage stock permission must approve it — you cannot approve your own.'}{' '}
              Approve or reject on{' '}
              <Link href="/returns" className="font-bold text-primary-emphasis hover:underline">
                Returns → Write-offs
              </Link>
              . This list covers every location.
            </Notice>
            {writeOffError && <Notice tone="danger">{writeOffError}</Notice>}
            <DataTable
              columns={writeOffColumns}
              data={writeOffPage.pageRows}
              getRowId={(row) => row.id}
              loading={isWriteOffsLoading}
              loadingText="Loading write-offs…"
              noun="write-offs"
              total={writeOffPage.total}
              page={writeOffPage.page}
              pageSize={writeOffPage.pageSize}
              onPageChange={writeOffPage.setPage}
              onPageSizeChange={writeOffPage.setPageSize}
              sort={writeOffSort}
              onSort={(column) =>
                setWriteOffSort((current) => toggleSort(current, column as WriteOffColumn, WRITE_OFF_DIRECTIONS))
              }
              stickyLastColumn={false}
              emptyState="No write-offs in this view."
            />
          </>
        )}
      </div>

      {writingOff && canExpiry && (
        <WriteOffModal
          row={writingOff}
          onClose={() => setWritingOff(null)}
          onSaved={() => {
            setWritingOff(null);
            setVersion((value) => value + 1);
          }}
        />
      )}

      {isPickingOpen && canExpiry && (
        <PickingSheetModal
          pharmacyId={activePharmacyId}
          scopeLabel={scopeLabel}
          canSeeCosts={canSeeCosts}
          onClose={() => setIsPickingOpen(false)}
        />
      )}

      {isQuarantineOpen && canExpiry && (
        <QuarantineModal
          expiredBatches={cards[0]?.batchCount ?? 0}
          onClose={() => setIsQuarantineOpen(false)}
          onDone={() => setVersion((value) => value + 1)}
        />
      )}

    </div>
  );
}

// ---------------------------------------------------------------------------

function WriteOffModal({ row, onClose, onSaved }: { row: ExpiryRow; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const formId = useId();
  const [reason, setReason] = useState<WriteOffReason>(defaultWriteOffReason(row));
  // An expired batch goes whole; breakage or damage is usually a few units,
  // and a quantity filled with the whole batch was one Enter from losing it.
  const [quantity, setQuantity] = useState(reason === 'Expired' ? String(row.stockQty) : '');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const problem = writeOffProblem({ quantity: Number(quantity), available: row.stockQty, reason, notes });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (problem) {
      toast.error(problem);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        stockCareApi.requestWriteOff({
          batchId: row.id,
          quantity: Number(quantity),
          reason,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      {
        success: (result) => `${result?.code ?? 'Write-off'} requested — it waits for approval on Returns.`,
        failure: 'The write-off request was refused.',
      },
    );
    setIsSaving(false);
    if (saved !== null) onSaved();
  };

  return (
    <Modal
      title="Request a write-off"
      description={
        <span className="tabular-nums">
          {row.medicineName} · batch {row.batchNo} · exp {formatDate(row.expiryDate)} ·{' '}
          {showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })} on hand
        </span>
      }
      icon={Trash2}
      tone="danger"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving || Boolean(problem)} className={buttonClass.danger}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />} Request write-off
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Quantity" required>
            <QtyUnit unit={row.salesUnitLabel} qty={quantity}>
              <input
                type="number"
                min={1}
                max={row.stockQty}
                step={1}
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                className={`${inputClass} tabular-nums font-semibold`}
              />
            </QtyUnit>
          </Field>
          <Field label="Reason" required>
            <SelectBox value={reason} onChange={(value) => setReason(value as WriteOffReason)}>
              {WRITE_OFF_REASONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Notes" span={2} hint="What the approver reads. Required for Other.">
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              className={textareaClass}
            />
          </Field>
        </FormGrid>
        {problem && Number(quantity) > 0 && <Notice tone="warning">{problem}</Notice>}
        <Notice tone="muted">Nothing leaves the stock balance until a different user approves this.</Notice>
      </form>
    </Modal>
  );
}

function PickingSheetModal({
  pharmacyId,
  scopeLabel,
  canSeeCosts,
  onClose,
}: {
  pharmacyId: string | undefined;
  scopeLabel: string;
  canSeeCosts: boolean;
  onClose: () => void;
}) {
  const [daysInput, setDaysInput] = useState('90');
  const withinDays = clampDays(daysInput, 1, 730, 90);
  const [sheet, setSheet] = useState<PickingSheet | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setSheet(await stockCareApi.pickingSheet({ withinDays, ...(pharmacyId ? { pharmacyId } : {}) }));
    } catch (loadError) {
      setSheet(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not build the picking sheet.');
    } finally {
      setIsLoading(false);
    }
  }, [withinDays, pharmacyId]);

  useDebouncedLoadEffect(load, [load], 300);

  const groups = useMemo(() => groupPickingRows(sheet?.rows ?? []), [sheet]);

  const print = () => {
    if (!sheet) return;
    const html = pickingSheetHtml({
      title: 'Expiry picking sheet',
      scopeLabel,
      withinDays: sheet.withinDays,
      generatedAt: formatDateTime(sheet.generatedAt),
      groups,
      formatExpiry: (value) => formatDate(value),
    });
    // Its own document of escaped HTML, so the app's sidebar and theme never
    // reach the paper; printed from a hidden frame that is removed afterwards,
    // so printing again and again leaves no windows behind to hang the app.
    printHtml(html);
  };

  return (
    <Modal
      title="Expiry picking sheet"
      description={`Near-expiry stock at ${scopeLabel}, in the order a sweep walks the shelves.`}
      icon={ClipboardList}
      tone="warning"
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Close
          </button>
          <button type="button" onClick={print} disabled={!sheet || sheet.rows.length === 0} className={buttonClass.primary}>
            <Printer className="w-4 h-4" /> Print
          </button>
        </>
      }
      bodyClassName="space-y-4"
    >
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Expiring within (days)" className="w-44">
          <input
            type="number"
            min={1}
            max={730}
            value={daysInput}
            onChange={(event) => setDaysInput(event.target.value)}
            className={`${inputClass} tabular-nums`}
          />
        </Field>
        {sheet && (
          <div className="text-xs text-muted-foreground tabular-nums pb-2.5">
            <span className="font-bold text-foreground">{count(sheet.totals.lineCount)}</span> lines
            {canSeeCosts && sheet.totals.stockValue !== undefined && <> · {money(sheet.totals.stockValue)} at cost</>}
            {sheet.totals.unplaced > 0 && (
              <span className="text-warning-emphasis font-bold"> · {count(sheet.totals.unplaced)} with no shelf</span>
            )}
          </div>
        )}
        {isLoading && <Loader2 className="w-4 h-4 animate-spin text-primary-emphasis mb-3" />}
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      {!isLoading && sheet && sheet.rows.length === 0 && (
        <Notice tone="success">Nothing in stock expires within {count(sheet.withinDays)} days here.</Notice>
      )}

      {groups.map((group) => (
        <section key={group.location ?? 'unplaced'} className="rounded-xl border border-border overflow-hidden">
          <header className="flex items-center gap-2 border-b border-border bg-muted/30 px-4 py-2 text-xs">
            <span className="font-bold text-foreground">{group.location ?? 'No shelf set'}</span>
            {group.name && <span className="text-muted-foreground">{group.name}</span>}
            {group.isRefrigerated && <span className="text-info-emphasis font-bold">cold</span>}
            <span className="ml-auto text-muted-foreground tabular-nums">{count(group.rows.length)}</span>
          </header>
          <table className="w-full text-[13px]">
            <tbody className="divide-y divide-border">
              {group.rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium text-foreground">{row.medicineName}</div>
                    <div className="text-[11px] text-muted-foreground tabular-nums">{row.medicineCode}</div>
                  </td>
                  <td className="px-4 py-2 tabular-nums text-primary-emphasis font-bold">{row.batchNo}</td>
                  <td className="px-4 py-2 tabular-nums text-muted-foreground">{formatDate(row.expiryDate)}</td>
                  <td className="px-4 py-2">
                    <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${expiryTone(row.daysToExpiry).className}`}>
                      {expiryTone(row.daysToExpiry).label}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums font-bold text-foreground whitespace-nowrap">
                    {showQty(row.stockQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </Modal>
  );
}

function QuarantineModal({
  expiredBatches,
  onClose,
  onDone,
}: {
  expiredBatches: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<QuarantineRunResult | null>(null);

  // The same call the Settings screen's button makes.
  const run = async () => {
    setIsRunning(true);
    const done = await toast.run(() => stockCareApi.quarantineRun(), {
      success: (outcome) =>
        outcome?.quarantined
          ? `${outcome.quarantined} expired batch${outcome.quarantined === 1 ? '' : 'es'} quarantined off the sellable shelf.`
          : 'Nothing to quarantine — no active batch is past its date.',
      failure: 'The quarantine run failed.',
    });
    setIsRunning(false);
    if (done) {
      setResult(done);
      onDone();
    }
  };

  return (
    <Modal
      title="Run expiry quarantine"
      description="Moves every active batch past its expiry date into quarantine, across all locations."
      icon={ShieldAlert}
      tone="danger"
      size="sm"
      onClose={onClose}
      footer={
        result ? (
          <button type="button" onClick={onClose} className={buttonClass.primary}>
            Done
          </button>
        ) : (
          <>
            <button type="button" onClick={onClose} className={buttonClass.ghost}>
              Cancel
            </button>
            <button type="button" onClick={() => void run()} disabled={isRunning} className={buttonClass.danger}>
              {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldAlert className="w-4 h-4" />} Run now
            </button>
          </>
        )
      }
    >
      {result ? (
        result.quarantined === 0 ? (
          <Notice tone="success">No active batch is past its date. Nothing moved.</Notice>
        ) : (
          <div className="space-y-3">
            <Notice tone="warning">
              {count(result.quarantined)} batch{result.quarantined === 1 ? '' : 'es'} quarantined. They can no longer
              be sold; request a write-off or a supplier return for each.
            </Notice>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-border p-3 text-xs tabular-nums text-foreground">
              {result.batches.join(', ')}
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3 text-[13px] text-foreground">
          <p>
            Quarantined stock stays on the books but cannot be billed. The run is safe to repeat: a batch already
            quarantined is left alone.
          </p>
          <Notice tone={expiredBatches > 0 ? 'warning' : 'muted'} icon={AlertTriangle}>
            {expiredBatches > 0
              ? `${count(expiredBatches)} expired batch${expiredBatches === 1 ? '' : 'es'} with stock at this location.`
              : 'No expired batch with stock at this location. Other locations may still have some.'}
          </Notice>
        </div>
      )}
    </Modal>
  );
}

export default function ExpiryPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading expiry…</div>}>
      <ExpiryScreen />
    </Suspense>
  );
}
