'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Download, Loader2, Lock, Search, Send, ShieldCheck } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  complianceApi,
  describeRecallNotice,
  H1RegisterEntry,
  recallCallList,
} from '@/lib/pharmacyApi';
import { count, daysAgoIso, formatDate, sharedUnit, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { buttonClass, inputClass, smallButtonClass } from '@/components/ui/form';

interface RecallTrace {
  batches: Array<{
    batchId: string;
    batchNo: string;
    medicineName: string | null;
    expiryDate: string;
    status: string;
    supplierName: string | null;
    onHandQty: number;
    /** What the quantities count ("Tablet"). */
    salesUnitLabel?: string | null;
    /** The pack ("Strip") and the loose units in one; 1 when there is no pack. */
    purchaseUnitLabel?: string | null;
    unitsPerPurchaseUnit?: number;
  }>;
  patients: Array<{
    saleId: string;
    invoiceNumber: string | null;
    soldOn: string | null;
    patientId: string | null;
    patientName: string | null;
    mobile: string | null;
    qty: number;
  }>;
  internalUse: Array<{
    consumptionId: string;
    departmentStore: string | null;
    procedureRecordId: string | null;
    qty: number;
    consumedAt: string | null;
  }>;
  summary: {
    dispensedToPatients: number;
    consumedInternally: number;
    stillOnHand: number;
  };
}

/**
 * The statutory register, and the search you run when a batch has to come back.
 *
 * The register itself is written by the backend on every H1 or X dispense —
 * nothing here creates entries, which is the point: a record that the counter
 * could edit would not be one.
 */
const NO_RECIPIENTS: RecallTrace['patients'] = [];

/** The API sends the stored entry, `updatedAt` included; the shared type leaves it out. */
type H1Row = H1RegisterEntry & { updatedAt?: string };

/** The traced batches' pack when they are all one item in one pack; otherwise only their shared loose unit. */
function traceQtyUnits(batches: RecallTrace['batches'], unitLabel: string): QtyUnits {
  const first = batches[0];
  const samePack =
    first !== undefined &&
    unitLabel !== 'unit' &&
    batches.every(
      (batch) =>
        (batch.purchaseUnitLabel ?? '') === (first.purchaseUnitLabel ?? '') &&
        Number(batch.unitsPerPurchaseUnit ?? 1) === Number(first.unitsPerPurchaseUnit ?? 1),
    );
  return samePack ? { unitsPerPack: first.unitsPerPurchaseUnit, packLabel: first.purchaseUnitLabel, unitLabel } : { unitLabel };
}
const NO_INTERNAL_USE: RecallTrace['internalUse'] = [];

/** The register opens newest-changed first; Sl. puts it back in register order. */
type H1Column = 'updatedAt' | 'serialNo';
const H1_DIRECTIONS: SortDirections<H1Column> = { updatedAt: 'DESC', serialNo: 'ASC' };
const H1_DEFAULT_SORT: TableSort<H1Column> = { column: 'updatedAt', direction: 'DESC' };
const h1SortValue = (row: H1Row, column: H1Column) =>
  column === 'serialNo' ? row.serialNo : row.updatedAt ? Date.parse(row.updatedAt) || 0 : 0;

export default function ScheduleH1Register() {
  const { hasAccess } = useRBAC();
  const toast = useToast();
  const canView = hasAccess('CAN_CREATE_POS_BILL');

  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [rows, setRows] = useState<H1Row[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [recallQuery, setRecallQuery] = useState('');
  const [trace, setTrace] = useState<RecallTrace | null>(null);
  // The batch number the trace on screen was run for. Notify uses this, not
  // the search box, so editing the box afterwards cannot send the notice about
  // a different batch from the one the pharmacist is looking at.
  const [tracedBatchNo, setTracedBatchNo] = useState<string | null>(null);
  const [isTracing, setIsTracing] = useState(false);
  const [isNotifying, setIsNotifying] = useState(false);

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setRows(await complianceApi.h1Register({ dateFrom, dateTo }));
    setIsLoading(false);
  }, [canView, dateFrom, dateTo]);

  useLoadEffect(load, [load]);

  const [sort, setSort] = usePersistentSort('compliance.h1-register', H1_DEFAULT_SORT, H1_DIRECTIONS);
  const sortedRows = useMemo(() => {
    const factor = sort.direction === 'ASC' ? 1 : -1;
    return [...rows].sort((a, b) => factor * (h1SortValue(a, sort.column) - h1SortValue(b, sort.column)));
  }, [rows, sort]);
  const paged = usePagedRows(sortedRows, `${dateFrom}|${dateTo}|${sort.column}|${sort.direction}`);

  const isFiltered = dateFrom !== daysAgoIso(30) || dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
  };

  const columns = useMemo<ColumnDef<H1Row>[]>(
    () => [
      {
        id: 'serialNo',
        header: 'Sl.',
        enableSorting: true,
        meta: { className: 'tabular-nums text-muted-foreground text-xs' },
        cell: ({ row: { original: row } }) => row.serialNo,
      },
      {
        id: 'entryDate',
        header: 'Date & invoice',
        meta: { className: 'tabular-nums text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{row.invoiceNumber ?? row.saleCode ?? '—'}</div>
            <div className="text-muted-foreground">{formatDate(row.entryDate)}</div>
          </>
        ),
      },
      {
        id: 'patient',
        header: 'Patient',
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.patientName}</div>
            <div className="text-xs text-muted-foreground tabular-nums">{row.patientMobile ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'prescriber',
        header: 'Prescriber',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div>{row.prescriberName ?? '—'}</div>
            {row.prescriberRegistrationNo && (
              <div className="text-[11px] text-muted-foreground tabular-nums">{row.prescriberRegistrationNo}</div>
            )}
          </>
        ),
      },
      {
        id: 'drug',
        header: 'Drug',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <span className="px-2 py-0.5 rounded-sm bg-danger/20 text-danger-emphasis border border-danger/30 font-semibold">
              {row.medicineName}
            </span>
            <div className="text-[11px] text-muted-foreground mt-0.5">{row.schedule}</div>
          </>
        ),
      },
      {
        id: 'batch',
        header: 'Batch',
        meta: { className: 'tabular-nums text-primary-emphasis text-xs font-bold' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.batchNo ?? '—'}
            <div className="text-[11px] text-muted-foreground">{formatDate(row.expiryDate)}</div>
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        meta: { align: 'center', className: 'font-bold tabular-nums text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => showQty(row.quantity, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
      {
        id: 'dispensedBy',
        header: 'Dispensed by',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.dispensedByName ?? '—',
      },
      dateModifiedColumn<H1Row>((row) => row.updatedAt, { sortable: true }),
    ],
    [],
  );
  const recipients = usePagedRows(trace?.patients ?? NO_RECIPIENTS, tracedBatchNo, 10);
  const internalUse = usePagedRows(trace?.internalUse ?? NO_INTERNAL_USE, tracedBatchNo, 10);
  // What the traced batch's quantities count ("Tablet"); "unit" across items.
  const traceUnit = sharedUnit(trace?.batches.map((batch) => batch.salesUnitLabel) ?? [], 'unit');
  const traceUnits = traceQtyUnits(trace?.batches ?? [], traceUnit);

  const runTrace = async (event: React.FormEvent) => {
    event.preventDefault();
    const batchNo = recallQuery.trim();
    if (!batchNo) return;
    setIsTracing(true);
    const result = await complianceApi.recallTrace({ batchNo });
    setTrace((result as unknown as RecallTrace) ?? null);
    setTracedBatchNo(result ? batchNo : null);
    setIsTracing(false);
    if (!result) toast.error(`No batch found for “${batchNo}”.`);
  };

  const notify = async () => {
    if (!trace || !tracedBatchNo) return;
    // One traced batch is named by id, so the notice cannot spill onto another
    // medicine that happens to share the batch number.
    const payload =
      trace.batches.length === 1 ? { batchId: trace.batches[0].batchId } : { batchNo: tracedBatchNo };
    setIsNotifying(true);
    const result = await toast.run(() => complianceApi.notifyRecall(payload), {
      success: (outcome) => describeRecallNotice(outcome),
      failure: 'Could not send the recall advisory.',
    });
    setIsNotifying(false);
    // Kept on screen longer than a success toast: these people still have to
    // be telephoned.
    const callList = recallCallList(result);
    if (callList) toast.error(callList);
  };

  const exportCsv = () => {
    const header = [
      'Serial',
      'Date',
      'Invoice',
      'Patient',
      'Mobile',
      'Prescriber',
      'Registration no.',
      'Drug',
      'Schedule',
      'Batch',
      'Expiry',
      'Quantity',
      'Dispensed by',
    ];
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const csv = [
      header.join(','),
      ...rows.map((row) =>
        [
          row.serialNo,
          row.entryDate,
          row.invoiceNumber ?? row.saleCode ?? '',
          row.patientName,
          row.patientMobile ?? '',
          row.prescriberName ?? '',
          row.prescriberRegistrationNo ?? '',
          row.medicineName,
          row.schedule,
          row.batchNo ?? '',
          row.expiryDate ?? '',
          row.quantity,
          row.dispensedByName ?? '',
        ]
          .map(escape)
          .join(','),
      ),
    ].join('\r\n');

    const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `schedule-h1-register-${dateFrom}-to-${dateTo}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Register exported.');
  };

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">The register is not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-4 border border-danger/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-danger-emphasis" /> Schedule H1 register &amp; batch recall
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Written automatically on every H1 or X dispense and kept for three years. Produced on
            inspection.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            onClick={exportCsv}
            disabled={rows.length === 0}
            className={buttonClass.secondary}
          >
            <Download className="w-4 h-4" /> Export CSV
          </button>
        </div>
      </div>

      {/* Recall */}
      <div className="glass-panel p-5 rounded-2xl border border-warning/40 bg-card space-y-3">
        <h2 className="font-bold text-warning-emphasis text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> Batch recall search
        </h2>

        <form onSubmit={runTrace} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={recallQuery}
              onChange={(event) => setRecallQuery(event.target.value)}
              placeholder="Batch number to trace…"
              aria-label="Batch number"
              className={`${inputClass} pl-9 tabular-nums`}
            />
          </div>
          <button
            type="submit"
            disabled={isTracing}
            className={buttonClass.primary}
          >
            {isTracing && <Loader2 className="w-4 h-4 animate-spin" />} Trace
          </button>
        </form>

        {trace && (
          <div className="space-y-3 pt-2 border-t border-border">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="p-3 bg-background rounded-xl border border-border">
                <div className="text-[11px] text-muted-foreground font-bold">
                  Dispensed to patients
                </div>
                <div className="text-lg font-black text-danger-emphasis">
                  {showQty(trace.summary.dispensedToPatients, traceUnits)}
                </div>
              </div>
              <div className="p-3 bg-background rounded-xl border border-border">
                <div className="text-[11px] text-muted-foreground font-bold">Used internally</div>
                <div className="text-lg font-black text-warning-emphasis">
                  {showQty(trace.summary.consumedInternally, traceUnits)}
                </div>
              </div>
              <div className="p-3 bg-background rounded-xl border border-border">
                <div className="text-[11px] text-muted-foreground font-bold">Still on hand</div>
                <div className="text-lg font-black text-primary-emphasis">
                  {showQty(trace.summary.stillOnHand, traceUnits)}
                </div>
              </div>
            </div>

            {trace.patients.length > 0 && (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground">
                    {count(trace.patients.length)} recipient(s)
                  </span>
                  <button
                    onClick={() => void notify()}
                    disabled={isNotifying}
                    className={smallButtonClass.primary}
                  >
                    <Send className="h-3.5 w-3.5" /> Send recall advisory to all
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y divide-border text-xs">
                  {recipients.pageRows.map((patient) => (
                    <div
                      key={`${patient.saleId}-${patient.invoiceNumber}`}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate">
                          {patient.patientName ?? 'Walk-in'}
                        </div>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {patient.invoiceNumber ?? '—'} &bull; {formatDate(patient.soldOn)} &bull;{' '}
                          {patient.mobile ?? 'no mobile'}
                        </div>
                      </div>
                      <span className="tabular-nums text-primary-emphasis shrink-0">
                        {showQty(patient.qty, traceUnits)}
                      </span>
                    </div>
                  ))}
                </div>
                <Pagination
                  page={recipients.page}
                  pageSize={recipients.pageSize}
                  total={recipients.total}
                  onPageChange={recipients.setPage}
                  noun="recipients"
                  variant="compact"
                  hideWhenSinglePage
                />
              </>
            )}

            {trace.internalUse.length > 0 && (
              <div className="text-xs">
                <div className="font-bold text-foreground mb-1">Internal use</div>
                {internalUse.pageRows.map((row) => (
                  <div key={row.consumptionId} className="text-muted-foreground tabular-nums">
                    {row.departmentStore ?? 'Department'} &bull; {showQty(row.qty, traceUnits)} &bull;{' '}
                    {formatDate(row.consumedAt)}
                  </div>
                ))}
                <Pagination
                  page={internalUse.page}
                  pageSize={internalUse.pageSize}
                  total={internalUse.total}
                  onPageChange={internalUse.setPage}
                  noun="issues"
                  variant="compact"
                  hideWhenSinglePage
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Register */}
      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <input
                type="date"
                value={dateFrom}
                max={dateTo}
                onChange={(event) => setDateFrom(event.target.value)}
                aria-label="From date"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
              to
              <input
                type="date"
                value={dateTo}
                min={dateFrom}
                onChange={(event) => setDateTo(event.target.value)}
                aria-label="To date"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
            </div>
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
          loadingText="Loading the register…"
          noun="entries"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => setSort((current) => toggleSort(current, column as H1Column, H1_DIRECTIONS))}
          // A register, not a list of things to act on: nothing to freeze.
          stickyLastColumn={false}
          emptyState="No Schedule H1 or X dispensing recorded in this window."
        />
      </div>
    </div>
  );
}
