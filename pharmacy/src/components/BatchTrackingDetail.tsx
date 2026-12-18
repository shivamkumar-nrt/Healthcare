'use client';

import React, { useCallback, useMemo, useRef, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { Calendar, History, Layers, PackageOpen, Users } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { complianceApi, inventoryApi } from '@/lib/pharmacyApi';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, expiryTone, formatDate, formatDateTime, money, showQty, type QtyUnits } from '@/lib/format';
import {
  type BatchTrace,
  type BatchTrackingRow,
  movementDelta,
  movementLocation,
  normaliseTrace,
  type StockMovement,
  type TraceInternalUse,
  type TracePatientLine,
} from '@/lib/batchTracking';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows, usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { PermissionNote } from '@/components/PermissionNote';

const TYPE_TONE: Record<string, string> = {
  'Stock In': 'text-success-emphasis',
  Returned: 'text-success-emphasis',
  'Stock Out': 'text-danger-emphasis',
  Dispensed: 'text-warning-emphasis',
  'Write Off': 'text-danger-emphasis',
  'Expired Removal': 'text-danger-emphasis',
  Adjustment: 'text-primary-emphasis',
};

const NO_PATIENTS: TracePatientLine[] = [];
const NO_INTERNAL_USE: TraceInternalUse[] = [];

/**
 * One batch, end to end: what the bill said, every movement since, and who
 * received it.
 *
 * Mounted with the batch id as its key, so choosing another batch starts from
 * nothing rather than showing the last batch's ledger under the new heading.
 */
export default function BatchTrackingDetail({
  row,
  scopedToCounter,
}: {
  row: BatchTrackingRow;
  /** The on-hand figure is the selected counter's rather than every location's. */
  scopedToCounter: boolean;
}) {
  const { currentUser, hasAccess } = useRBAC();
  // Each section asks for what its own route enforces: the ledger is stock
  // only, the trace is expiry or dispensing.
  const canLedger = hasAccess('CAN_MANAGE_STOCK');
  const canTrace = hasAccess('CAN_HANDLE_EXPIRY') || hasAccess('CAN_CREATE_POS_BILL');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const units = useMemo<QtyUnits>(
    () => ({ unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
    [row.unitsPerPurchaseUnit, row.purchaseUnitLabel, row.salesUnitLabel],
  );

  const tone = expiryTone(row.daysToExpiry);

  return (
    <div className="space-y-4">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div className="min-w-0">
            <h2 className="font-bold text-foreground text-base truncate">{row.medicineName}</h2>
            <p className="text-xs text-muted-foreground tabular-nums">
              {[row.medicineCode, row.strength, row.category].filter(Boolean).join(' • ') || '—'}
            </p>
          </div>
          <Link
            href={`/inventory?search=${encodeURIComponent(row.batchNo)}`}
            className="px-3 py-1.5 bg-card border border-border text-foreground font-bold rounded-xl text-xs flex items-center gap-1.5 hover:border-primary"
          >
            <Layers className="w-3.5 h-3.5 text-primary-emphasis" /> Open in stock register
          </Link>
        </div>

        <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-3 text-xs">
          <Fact label="Batch">
            <span className="font-black text-primary-emphasis tabular-nums">{row.batchNo}</span>
          </Fact>
          <Fact label="Expiry">
            <span className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <Calendar className="w-3 h-3 text-muted-foreground" />
              {formatDate(row.expiryDate)}
              <span className={`px-1.5 py-0.5 rounded-sm border text-[11px] font-black ${tone.className}`}>
                {tone.label}
              </span>
            </span>
          </Fact>
          <Fact label="Status">{row.status || '—'}</Fact>
          <Fact label="Supplier">{row.supplierName || '—'}</Fact>
          <Fact label="Supplier invoice">
            <span className="tabular-nums">{row.supplierInvoiceNo || '—'}</span>
          </Fact>
          <Fact label="Received on">
            <span className="tabular-nums">{formatDate(row.receivedAt)}</span>
          </Fact>
          <Fact label={scopedToCounter ? 'On hand at this pharmacy' : 'On hand, all locations'}>
            <span className="font-black tabular-nums">{showQty(row.stockQty, units)}</span>
          </Fact>
          <Fact label="MRP">
            <span className="font-bold text-primary-emphasis tabular-nums">{money(row.mrp)}</span>
          </Fact>
          {canSeeCosts && row.purchasePrice !== undefined && (
            <Fact label="Cost / stock value">
              <span className="tabular-nums">
                {money(row.purchasePrice)} &bull; {row.stockValue === undefined ? '—' : money(row.stockValue)}
              </span>
            </Fact>
          )}
        </dl>
      </div>

      {canLedger ? (
        <MovementLedger batchId={row.id} units={units} />
      ) : (
        <PermissionNote>
          {permissionHelp('open the stock movement ledger', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
          ])}
        </PermissionNote>
      )}

      {canTrace ? (
        <RecallTrace batchId={row.id} units={units} />
      ) : (
        <PermissionNote>
          {permissionHelp('see who received a batch', currentUser?.role, [
            'tenant:pharmacy.inventory:expiry',
            'tenant:pharmacy.dispensing:issue',
          ])}
        </PermissionNote>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold text-muted-foreground">{label}</dt>
      <dd className="text-foreground font-semibold mt-0.5 break-words">{children}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** The ledger columns a header click sorts - ones the stock-transactions API declares sortable. */
type LedgerSortColumn = 'transactionDate' | 'type' | 'newStock';

const LEDGER_SORT_DIRECTIONS: SortDirections<LedgerSortColumn> = {
  transactionDate: 'DESC',
  type: 'ASC',
  newStock: 'DESC',
};

const DEFAULT_LEDGER_SORT: TableSort<LedgerSortColumn> = { column: 'transactionDate', direction: 'DESC' };

function MovementLedger({ batchId, units }: { batchId: string; units: QtyUnits }) {
  const [entries, setEntries] = useState<StockMovement[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [sort, setSort] = usePersistentSort('batch-tracking.ledger', DEFAULT_LEDGER_SORT, LEDGER_SORT_DIRECTIONS);
  const paging = usePageState(sortParam(sort), 10);
  const { page, pageSize } = paging;
  // Only the latest request may land: paging twice quickly could otherwise
  // put the first page's rows under the second page's number.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setIsLoading(true);
    // Every location, not just the selected counter: the batch's story starts
    // with the receipt into the warehouse and runs through the transfer to
    // the shelf, and a counter-only view would begin half way through.
    const result = await inventoryApi.stockTransactions({
      'filter.batchId': batchId,
      sortBy: sortParam(sort),
      limit: pageSize,
      page,
    });
    if (request !== latest.current) return;
    setEntries(result.data as unknown as StockMovement[]);
    setTotal(result.meta.totalItems);
    setIsLoading(false);
  }, [batchId, sort, page, pageSize]);

  useLoadEffect(load, [load]);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as LedgerSortColumn, LEDGER_SORT_DIRECTIONS));

  const columns = useMemo<ColumnDef<StockMovement>[]>(
    () => [
      {
        id: 'transactionDate',
        header: 'When',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: entry } }) => formatDateTime(entry.transactionDate),
      },
      {
        id: 'type',
        header: 'Type',
        enableSorting: true,
        meta: { className: 'text-xs' },
        cell: ({ row: { original: entry } }) => (
          <>
            <span className={`font-bold ${TYPE_TONE[entry.type] ?? 'text-foreground'}`}>{entry.type}</span>
            {entry.reason && (
              <div className="text-[11px] text-muted-foreground max-w-56 truncate" title={entry.reason}>
                {entry.reason}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'location',
        header: 'Location',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: entry } }) => movementLocation(entry),
      },
      {
        id: 'reference',
        header: 'Reference',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: entry } }) => entry.referenceCode ?? entry.code,
      },
      {
        id: 'qty',
        header: 'Qty',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold whitespace-nowrap' },
        cell: ({ row: { original: entry } }) => {
          const delta = movementDelta(entry);
          return (
            <span className={delta < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}>
              {delta > 0 ? '+' : delta < 0 ? '-' : ''}
              {showQty(Math.abs(delta), units)}
            </span>
          );
        },
      },
      {
        id: 'newStock',
        header: 'Balance',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: entry } }) => showQty(entry.newStock, units),
      },
    ],
    [units],
  );

  return (
    <div className="glass-panel rounded-2xl border border-border bg-card overflow-hidden">
      <div className="px-4 pt-4 pb-3 space-y-3">
        <div>
          <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
            <History className="w-4 h-4 text-primary-emphasis" /> Movement ledger
          </h3>
          <p className="text-[11px] text-muted-foreground">Every location, newest first.</p>
        </div>
        <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
      </div>
      <DataTable
        columns={columns}
        data={entries}
        getRowId={(entry) => entry.id}
        loading={isLoading}
        loadingText="Loading movements…"
        noun="movements"
        noBorder
        stickyLastColumn={false}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={paging.setPage}
        onPageSizeChange={paging.setPageSize}
        sort={sort}
        onSort={onSort}
        emptyState="No recorded movement for this batch yet."
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

/**
 * Who received the batch - the recall list. Names and mobiles appear here and
 * nowhere else on the screen, and are never logged: this section exists so a
 * pharmacist can telephone them.
 */
function RecallTrace({ batchId, units }: { batchId: string; units: QtyUnits }) {
  const [trace, setTrace] = useState<BatchTrace | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    setTrace(normaliseTrace(await complianceApi.recallTrace({ batchId })));
    setIsLoading(false);
  }, [batchId]);

  useLoadEffect(load, [load]);

  const patients = usePagedRows(trace?.patients ?? NO_PATIENTS, null, 10);
  const internalUse = usePagedRows(trace?.internalUse ?? NO_INTERNAL_USE, null, 10);

  const patientColumns = useMemo<ColumnDef<TracePatientLine>[]>(
    () => [
      {
        id: 'invoice',
        header: 'Invoice',
        meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: line } }) => line.invoiceNumber ?? '—',
      },
      {
        id: 'soldOn',
        header: 'Sold on',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: line } }) => formatDate(line.soldOn),
      },
      {
        id: 'patient',
        header: 'Patient',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: line } }) => line.patientName ?? '—',
      },
      {
        id: 'mobile',
        header: 'Mobile',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: line } }) => line.mobile ?? '—',
      },
      {
        id: 'qty',
        header: 'Qty',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: line } }) => showQty(line.qty, units),
      },
    ],
    [units],
  );

  const internalUseColumns = useMemo<ColumnDef<TraceInternalUse>[]>(
    () => [
      {
        id: 'departmentStore',
        header: 'Department store',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: line } }) => line.departmentStore ?? '—',
      },
      {
        id: 'procedureRecord',
        header: 'Procedure record',
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: line } }) => (
          <div className="max-w-40 truncate" title={line.procedureRecordId ?? undefined}>
            {line.procedureRecordId ?? '—'}
          </div>
        ),
      },
      {
        id: 'consumedAt',
        header: 'When',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: line } }) => formatDateTime(line.consumedAt),
      },
      {
        id: 'qty',
        header: 'Qty',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: line } }) => showQty(line.qty, units),
      },
    ],
    [units],
  );

  return (
    <div className="glass-panel rounded-2xl border border-border bg-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-foreground text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-primary-emphasis" /> Where it went
          </h3>
          <p className="text-[11px] text-muted-foreground">
            Patients it was sold to and departments that used it - the list a recall works from.
          </p>
        </div>
        {/* One trace feeds both lists below, so one Refresh serves them. */}
        <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
      </div>

      {!isLoading && !trace ? (
        <p className="text-xs text-danger-emphasis">The trace for this batch could not be loaded.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3 text-xs">
            <TraceFigure label="Sold to patients" value={trace?.summary.dispensedToPatients} units={units} />
            <TraceFigure label="Used in departments" value={trace?.summary.consumedInternally} units={units} />
            <TraceFigure label="Still on hand, all locations" value={trace?.summary.stillOnHand} units={units} />
          </div>

          <div className="rounded-xl border border-border overflow-hidden">
            <div className="px-3 py-2 bg-muted text-[11px] font-bold text-muted-foreground">
              Patients ({count(patients.total)})
            </div>
            <DataTable
              columns={patientColumns}
              data={patients.pageRows}
              loading={isLoading}
              noun="sales"
              noBorder
              stickyLastColumn={false}
              total={patients.total}
              page={patients.page}
              pageSize={patients.pageSize}
              onPageChange={patients.setPage}
              onPageSizeChange={patients.setPageSize}
              emptyState="Not sold to any patient."
            />
          </div>

          <div className="rounded-xl border border-border overflow-hidden">
            <div className="px-3 py-2 bg-muted text-[11px] font-bold text-muted-foreground flex items-center gap-1.5">
              <PackageOpen className="w-3.5 h-3.5" /> Used in departments ({count(internalUse.total)})
            </div>
            <DataTable
              columns={internalUseColumns}
              data={internalUse.pageRows}
              loading={isLoading}
              noun="uses"
              noBorder
              stickyLastColumn={false}
              total={internalUse.total}
              page={internalUse.page}
              pageSize={internalUse.pageSize}
              onPageChange={internalUse.setPage}
              onPageSizeChange={internalUse.setPageSize}
              emptyState="Not used by any department."
            />
          </div>
        </>
      )}
    </div>
  );
}

function TraceFigure({
  label,
  value,
  units,
}: {
  label: string;
  value: number | undefined;
  units: QtyUnits;
}) {
  return (
    <div className="p-3 rounded-xl bg-background border border-border">
      <div className="text-[11px] text-muted-foreground font-bold">{label}</div>
      <div className="text-lg font-black text-foreground tabular-nums mt-0.5">
        {value === undefined ? '—' : showQty(value, units)}
      </div>
    </div>
  );
}
