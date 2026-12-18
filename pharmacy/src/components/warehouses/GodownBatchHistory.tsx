'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, ArrowDownUp, BookOpen, ChevronRight } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { supplyApi, type GodownBatchHistory as History } from '@/lib/api/supplyApi';
import { count, formatDate, formatDateTime, money, showQty, type QtyUnits } from '@/lib/format';
import { KIND_LABEL, type MovementKind } from '@/lib/godownBatchHistory';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePersistentSort } from '@/lib/usePersistentSort';
import type { SortDirections, TableSort } from '@/lib/tableSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, buttonClass, inputClass } from '@/components/ui/form';

type HistoryRow = History['rows'][number];

/** The passbook sorts by date only; newest first unless the operator flipped it (remembered). */
const ORDER_DIRECTIONS: SortDirections<'date'> = { date: 'DESC' };
const DEFAULT_ORDER: TableSort<'date'> = { column: 'date', direction: 'DESC' };

const KIND_OPTIONS = [
  { value: '', label: 'Every movement' },
  ...(Object.keys(KIND_LABEL) as MovementKind[]).map((key) => ({ value: key, label: KIND_LABEL[key] })),
];

const KIND_TONE: Record<MovementKind, string> = {
  received: 'text-success-emphasis',
  back: 'text-info',
  adjusted: 'text-warning-emphasis',
  sent: 'text-foreground',
  writeoff: 'text-danger-emphasis',
  note: 'text-muted-foreground',
};

/** A signed count with its unit; nothing moved reads as a plain "0 tablets", not "+0". */
const signed = (value: number, units: QtyUnits) =>
  value > 0 ? `+${showQty(value, units)}` : value < 0 ? `−${showQty(-value, units)}` : showQty(0, units);

function Figure({ label, value, tone = 'text-foreground' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`text-base font-bold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}

/**
 * One batch's passbook at one godown, opened from the godown's inventory.
 *
 * The movements come a page at a time and the totals are worked out by the
 * server over all of them, so a batch with thousands of movements opens as
 * quickly as one with three.
 */
export default function GodownBatchHistory({ warehouseId, batchId }: { warehouseId: string; batchId: string }) {
  const { currentUser, hasAccess } = useRBAC();
  const canStock = hasAccess('CAN_MANAGE_STOCK');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [kind, setKind] = useState<MovementKind | ''>('');
  const [orderSort, setOrderSort] = usePersistentSort('warehouses.batch-history', DEFAULT_ORDER, ORDER_DIRECTIONS);
  const order: 'desc' | 'asc' = orderSort.direction === 'DESC' ? 'desc' : 'asc';
  const setOrder = (next: 'desc' | 'asc') =>
    setOrderSort({ column: 'date', direction: next === 'desc' ? 'DESC' : 'ASC' });
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [history, setHistory] = useState<History | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canStock) return;
    setIsLoading(true);
    try {
      setHistory(
        await supplyApi.batchHistory(warehouseId, batchId, {
          page,
          limit: pageSize,
          order,
          kind: kind || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The batch history could not be read.');
    } finally {
      setIsLoading(false);
    }
  }, [canStock, warehouseId, batchId, page, pageSize, order, kind, dateFrom, dateTo]);
  useLoadEffect(load, [load]);

  // A new filter starts again from the first page.
  const refilter =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  // What every figure on this page counts ("Tablet"): one batch, one unit.
  // What is held reads in packs first ("73 strips + 9 tablets").
  const unit = history?.batch.salesUnitLabel;
  const packUnit = history?.batch.purchaseUnitLabel;
  const perPack = history?.batch.unitsPerPurchaseUnit;
  const units = useMemo<QtyUnits>(
    () => ({ unitsPerPack: perPack, packLabel: packUnit, unitLabel: unit }),
    [perPack, packUnit, unit],
  );
  const stock = useCallback((qty: number) => showQty(qty, units), [units]);

  const columns = useMemo<ColumnDef<HistoryRow>[]>(
    () => [
      {
        id: 'transactionDate',
        header: 'Date',
        meta: { className: 'tabular-nums text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDateTime(row.transactionDate)}
            <span className="block text-[11px] text-muted-foreground">{row.code}</span>
          </>
        ),
      },
      {
        id: 'kind',
        header: 'What',
        cell: ({ row: { original: row } }) => (
          <span className={`font-semibold ${KIND_TONE[row.kind]}`}>{KIND_LABEL[row.kind]}</span>
        ),
      },
      {
        id: 'in',
        header: 'In',
        meta: { align: 'right', className: 'tabular-nums text-success-emphasis' },
        cell: ({ row: { original: row } }) => (row.delta > 0 ? `+${showQty(row.delta, units)}` : ''),
      },
      {
        id: 'out',
        header: 'Out',
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (row.delta < 0 ? `−${showQty(-row.delta, units)}` : ''),
      },
      {
        id: 'newStock',
        header: 'Balance',
        meta: { align: 'right', className: 'tabular-nums font-semibold whitespace-nowrap' },
        cell: ({ row: { original: row } }) => stock(row.newStock),
      },
      {
        id: 'referenceCode',
        header: 'Document',
        meta: { className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => row.referenceCode ?? '—',
      },
      {
        id: 'details',
        header: 'Details',
        meta: { className: 'text-xs text-muted-foreground min-w-48 max-w-sm', wrap: true },
        cell: ({ row: { original: row } }) => row.reason ?? row.referenceType ?? row.type,
      },
    ],
    [units, stock],
  );

  if (!canStock) {
    return (
      <PermissionNote>
        {permissionHelp("read a godown's batch history", currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
      </PermissionNote>
    );
  }

  const summary = history?.summary;
  const filtered = Boolean(kind || dateFrom || dateTo);

  return (
    <div className="space-y-5">
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Link href="/warehouses" className="hover:text-foreground hover:underline">
          Warehouses
        </Link>
        <ChevronRight className="w-3 h-3" />
        <Link href={`/warehouses/${encodeURIComponent(warehouseId)}`} className="hover:text-foreground hover:underline">
          {history?.warehouse.name ?? 'Godown'}
        </Link>
        <ChevronRight className="w-3 h-3" />
        <span className="text-foreground font-semibold">
          {history ? `${history.batch.medicineName} · Batch ${history.batch.batchNo}` : 'Batch'}
        </span>
      </nav>

      <header className="bg-card border border-border rounded-xl p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-info/10 text-info flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-foreground">
              {history ? `Batch ${history.batch.batchNo}` : 'Batch history'}
            </h1>
            {history && (
              <p className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-foreground">{history.batch.medicineName}</span>
                {history.batch.medicineCode && <span className="tabular-nums">{history.batch.medicineCode}</span>}
                <span>Expires {history.batch.expiryDate ? formatDate(history.batch.expiryDate) : '—'}</span>
                {history.batch.mrp !== null && <span>MRP {money(history.batch.mrp)}</span>}
                <span>at {history.warehouse.name}</span>
              </p>
            )}
          </div>
        </div>
      </header>

      {error && <Notice tone="danger">{error}</Notice>}

      {summary && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
            <Figure label="Opening" value={stock(summary.opening)} />
            <Figure label="Received" value={signed(summary.received, units)} tone="text-success-emphasis" />
            <Figure label="Came back" value={signed(summary.cameBack, units)} tone="text-info" />
            <Figure
              label="Adjusted"
              value={signed(summary.adjusted, units)}
              tone="text-warning-emphasis"
            />
            <Figure label="Sent out" value={signed(-summary.sentOut, units)} />
            <Figure label="Written off" value={signed(-summary.writtenOff, units)} tone="text-danger-emphasis" />
            <Figure label="By the ledger" value={stock(summary.ledgerHeld)} />
            <Figure
              label="Held now"
              value={stock(summary.held)}
              tone={summary.matches ? 'text-success-emphasis' : 'text-danger-emphasis'}
            />
          </div>
          {summary.matches ? (
            <p className="text-xs text-success-emphasis">
              Opening + received + came back ± adjusted − sent out − written off ={' '}
              {stock(summary.ledgerHeld)}, matching the {stock(summary.held)} held. {count(summary.movements)} movement{summary.movements === 1 ? '' : 's'}
              {summary.firstAt && summary.lastAt
                ? `, ${formatDate(summary.firstAt)} – ${formatDate(summary.lastAt)}`
                : ''}
              .
            </p>
          ) : (
            <Notice tone="danger">
              <AlertTriangle className="inline w-4 h-4 mr-1" />
              The ledger adds up to {stock(summary.ledgerHeld)} but the godown holds{' '}
              {stock(summary.held)}: reconcile this batch.
            </Notice>
          )}
        </>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <>
              <DataTableFilter
                label="Movement kind"
                value={kind}
                onChange={refilter((value: string) => setKind(value as MovementKind | ''))}
                options={KIND_OPTIONS}
              />
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                From
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(event) => refilter(setDateFrom)(event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(event) => refilter(setDateTo)(event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <button
                type="button"
                onClick={() => refilter(setOrder)(order === 'desc' ? 'asc' : 'desc')}
                className={`${buttonClass.secondary} h-9`}
              >
                <ArrowDownUp className="w-4 h-4" /> {order === 'desc' ? 'Newest first' : 'Oldest first'}
              </button>
            </>
          }
          isFiltered={filtered}
          onReset={() => {
            setKind('');
            setDateFrom('');
            setDateTo('');
            setPage(1);
          }}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={history?.rows ?? []}
          getRowId={(row) => row.id}
          loading={isLoading}
          loadingText="Loading movements…"
          noun="movements"
          total={history?.meta.totalItems ?? 0}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={refilter(setPageSize)}
          pageSizeOptions={[25, 50, 100, 200]}
          emptyState={
            filtered ? 'No movement matches these filters.' : 'No movement of this batch is recorded at this godown.'
          }
        />
      </div>
    </div>
  );
}
