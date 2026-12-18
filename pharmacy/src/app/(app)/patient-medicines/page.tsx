'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Download, ListChecks, Loader2, Pill, Search } from 'lucide-react';
import { PatientTabs } from '@/components/PatientTabs';
import { useRBAC } from '@/lib/rbacStore';
import { profilesApi, type CustomerProfile } from '@/lib/pharmacyApi';
import { searchPatients, type PatientOption } from '@/lib/posTypes';
import { stockCareApi, type SaleWithLines } from '@/lib/api/stockCareApi';
import {
  dispenseLines,
  fileSlug,
  mapWithLimit,
  medicineHistory,
  sortRows,
  toCsv,
  TONE_BADGE,
  type DispenseLine,
  type MedicineHistoryRow,
} from '@/lib/stockCare';
import { count, formatDate, formatExpiry, money, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useTypeahead } from '@/lib/useTypeahead';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, Segmented, buttonClass, inputClass } from '@/components/ui/form';
import { clinicalAlertLine } from '@/lib/rxAlerts';

type Tab = 'medicines' | 'lines';

type MedicineColumn = 'medicineName' | 'totalQty' | 'timesBought' | 'lastBoughtOn' | 'runOutOn';
const MEDICINE_DIRECTIONS: SortDirections<MedicineColumn> = {
  medicineName: 'ASC',
  totalQty: 'DESC',
  timesBought: 'DESC',
  lastBoughtOn: 'DESC',
  runOutOn: 'ASC',
};

type LineColumn = 'date' | 'medicineName' | 'qty' | 'totalAmount';
const LINE_DIRECTIONS: SortDirections<LineColumn> = {
  date: 'DESC',
  medicineName: 'ASC',
  qty: 'DESC',
  totalAmount: 'DESC',
};

// Worked out from the bills, so no Date modified: latest purchase first; a picked sort is remembered.
const MEDICINE_DEFAULT_SORT: TableSort<MedicineColumn> = { column: 'lastBoughtOn', direction: 'DESC' };
const LINE_DEFAULT_SORT: TableSort<LineColumn> = { column: 'date', direction: 'DESC' };

/** Bills read for the line view. Each is one request; past this the roll-up still covers them. */
const LINE_BILL_LIMIT = 60;

/**
 * Patient medicine history — every medicine one patient has been given, and
 * when the next one is due.
 *
 * "By medicine" is the profile's own roll-up (units, times bought, last
 * bought) with the refill on file for the due hint. "Every dispensing" opens
 * the patient's recent bills and lists each line with its batch, which is the
 * view a recall or an allergy question needs. Both export as CSV here in the
 * browser; nothing is sent anywhere.
 */
function PatientMedicinesScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, hasAccess } = useRBAC();

  // customers/:patientId/profile and pos/sales/:id both take dispensing or
  // sales-records (controller L662-665, L5019-5022).
  const canRead = hasAccess('CAN_VIEW_PATIENT_LOGS');
  const canSearch = hasAccess('CAN_SEARCH_PATIENTS');

  const patientId = searchParams.get('patient');
  const openPatient = (id: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('patient', id);
    else params.delete('patient');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const [term, setTerm] = useState('');
  const { results: matches, isSearching } = useTypeahead<PatientOption>(term, (value) => searchPatients(value, 15), {
    enabled: canRead && canSearch && !patientId,
  });

  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    if (!canRead || !patientId) {
      setProfile(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setProfile(await profilesApi.customer(patientId));
    } catch (loadError) {
      setProfile(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not open this patient.');
    } finally {
      setIsLoading(false);
    }
  }, [canRead, patientId]);

  useLoadEffect(load, [load, version]);

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open patient medicine history', currentUser?.role, [
          'tenant:nav.pharmacy.sales-records:read',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-primary/10 border border-primary/30 rounded-xl text-primary-emphasis">
            <Pill className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Patients</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Everything one patient has been dispensed, when they last bought it, and when it is next due.
            </p>
          </div>
        </div>
        {patientId && (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => openPatient(null)} className={buttonClass.secondary}>
              <ArrowLeft className="w-4 h-4" /> Another patient
            </button>
          </div>
        )}
      </div>

      <PatientTabs active="medicines" patientId={patientId} />

      {!patientId ? (
        canSearch ? (
          <div className="max-w-2xl space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Name, patient number or mobile"
                aria-label="Find a patient"
                autoFocus
                className={`${inputClass} pl-9`}
              />
            </div>
            {isSearching && (
              <p className="text-xs text-muted-foreground flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching…
              </p>
            )}
            {!isSearching && term.trim().length >= 2 && matches.length === 0 && (
              <p className="text-xs text-muted-foreground">No registered patient matches that.</p>
            )}
            {matches.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {matches.map((patient) => (
                  <li key={patient.id}>
                    <button
                      onClick={() => openPatient(patient.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-muted"
                    >
                      <span>
                        <span className="block text-sm font-medium text-foreground">{patient.fullName}</span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          {patient.patientNumber ?? '—'}
                          {patient.phone ? ` · ${patient.phone}` : ''}
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-info">Open</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <PermissionNote>
            {permissionHelp('search patients', currentUser?.role, ['tenant:patient.registration:search'])}
          </PermissionNote>
        )
      ) : isLoading && !profile ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading the patient…
        </p>
      ) : error ? (
        <Notice tone="danger">{error}</Notice>
      ) : profile ? (
        <MedicinesView
          key={`${patientId}|${version}`}
          profile={profile}
          patientId={patientId}
          onRefresh={() => setVersion((value) => value + 1)}
        />
      ) : null}
    </div>
  );
}

function downloadCsv(filename: string, body: string) {
  // The BOM makes Excel read the ₹ and any non-Latin name correctly.
  const blob = new Blob([`﻿${body}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function MedicinesView({
  profile,
  patientId,
  onRefresh,
}: {
  profile: CustomerProfile;
  patientId: string;
  /** Reads the patient again; the view remounts with the fresh profile. */
  onRefresh: () => void;
}) {
  const name = String(profile.customer.name ?? 'patient');
  const [tab, setTab] = useState<Tab>('medicines');
  const [search, setSearch] = useState('');
  const today = todayIso();

  // --- by medicine ----------------------------------------------------------
  const history = useMemo(() => medicineHistory(profile, today), [profile, today]);
  const dueCount = history.filter((row) => row.hint.tone === 'danger' || row.hint.tone === 'warning').length;
  const totalUnits = history.reduce((sum, row) => sum + row.totalQty, 0);

  const [medicineSort, setMedicineSort] = usePersistentSort('patient-medicines.medicines', MEDICINE_DEFAULT_SORT, MEDICINE_DIRECTIONS);
  const medicineRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = needle ? history.filter((row) => row.medicineName.toLowerCase().includes(needle)) : history;
    return sortRows(filtered, (row: MedicineHistoryRow) => row[medicineSort.column], medicineSort.direction);
  }, [history, search, medicineSort]);
  const medicinePage = usePagedRows(medicineRows, `${search.trim()}|${medicineSort.column}:${medicineSort.direction}`);

  // --- every dispensing -----------------------------------------------------
  const [sales, setSales] = useState<SaleWithLines[] | null>(null);
  const [failedBills, setFailedBills] = useState(0);
  const [isLinesLoading, setIsLinesLoading] = useState(false);
  const billIds = useMemo(
    () =>
      profile.bills
        .map((bill) => String(bill.saleId ?? ''))
        .filter(Boolean)
        .slice(0, LINE_BILL_LIMIT),
    [profile.bills],
  );

  const loadLines = useCallback(async () => {
    if (tab !== 'lines' || sales !== null) return;
    setIsLinesLoading(true);
    const results = await mapWithLimit(billIds, 4, (id) => stockCareApi.saleWithLines(id));
    setSales(results.filter((sale): sale is SaleWithLines => sale !== null));
    setFailedBills(results.filter((sale) => sale === null).length);
    setIsLinesLoading(false);
  }, [tab, sales, billIds]);

  useLoadEffect(loadLines, [loadLines]);

  const lines = useMemo(() => dispenseLines(sales ?? []), [sales]);
  /** What each line's quantity counts, keyed as `dispenseLines` keys its lines. */
  const unitByLine = useMemo(() => {
    const units = new Map<string, QtyUnits>();
    for (const sale of sales ?? []) {
      for (const item of sale.items ?? []) units.set(`${sale.id}-${item.id}`, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel });
    }
    return units;
  }, [sales]);
  const [lineSort, setLineSort] = usePersistentSort('patient-medicines.lines', LINE_DEFAULT_SORT, LINE_DIRECTIONS);
  const lineRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const filtered = needle
      ? lines.filter((line) => [line.medicineName, line.batchNo, line.invoice].some((value) => value?.toLowerCase().includes(needle)))
      : lines;
    return sortRows(filtered, (line: DispenseLine) => line[lineSort.column], lineSort.direction);
  }, [lines, search, lineSort]);
  const linePage = usePagedRows(lineRows, `${search.trim()}|${lineSort.column}:${lineSort.direction}`);

  const exportCsv = () => {
    const slug = fileSlug(name);
    if (tab === 'medicines') {
      downloadCsv(
        `medicine-history-${slug}-${today}.csv`,
        toCsv(
          ['Medicine', 'Units', 'Unit', 'Times bought', 'Last bought', 'Refill runs out', 'Refill status', 'Due'],
          medicineRows.map((row) => [
            row.medicineName,
            row.totalQty,
            row.salesUnitLabel ?? '',
            row.timesBought,
            row.lastBoughtOn ?? '',
            row.runOutOn ?? '',
            row.refillStatus ?? '',
            row.hint.label,
          ]),
        ),
      );
    } else {
      downloadCsv(
        `dispensing-lines-${slug}-${today}.csv`,
        toCsv(
          ['Date', 'Invoice', 'Medicine', 'Batch', 'Expiry', 'Qty', 'Returned', 'Unit', 'Amount'],
          lineRows.map((line) => [
            line.date ?? '',
            line.invoice,
            line.medicineName,
            line.batchNo ?? '',
            line.expiryDate ?? '',
            line.qty,
            line.returnedQty,
            unitByLine.get(line.key)?.unitLabel ?? '',
            line.totalAmount,
          ]),
        ),
      );
    }
  };

  const canExport = tab === 'medicines' ? medicineRows.length > 0 : lineRows.length > 0;

  // Both views are worked out from the patient's bills, not stored rows of
  // their own, so neither carries a Date modified column.
  const medicineColumns = useMemo<ColumnDef<MedicineHistoryRow>[]>(
    () => [
      {
        id: 'medicineName',
        header: 'Medicine',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName,
      },
      {
        id: 'totalQty',
        header: 'Units',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => showQty(row.totalQty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel }),
      },
      {
        id: 'timesBought',
        header: 'Times',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.timesBought),
      },
      {
        id: 'lastBoughtOn',
        header: 'Last bought',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDate(row.lastBoughtOn)}
            {row.daysSinceLast !== null && row.daysSinceLast > 0 && (
              <span className="block text-[11px]">{count(row.daysSinceLast)} days ago</span>
            )}
          </>
        ),
      },
      {
        id: 'runOutOn',
        header: 'Refill runs out',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDate(row.runOutOn)}
            {row.refillStatus && <span className="block text-[11px]">{row.refillStatus}</span>}
          </>
        ),
      },
      {
        id: 'due',
        header: 'Due',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <span className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${TONE_BADGE[row.hint.tone]}`}>
            {row.hint.label}
          </span>
        ),
      },
    ],
    [],
  );

  const lineColumns = useMemo<ColumnDef<DispenseLine>[]>(
    () => [
      {
        id: 'date',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: line } }) => formatDate(line.date),
      },
      {
        id: 'invoice',
        header: 'Invoice',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: line } }) => line.invoice,
      },
      {
        id: 'medicineName',
        header: 'Medicine',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: line } }) => line.medicineName,
      },
      {
        id: 'batch',
        header: 'Batch',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: line } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{line.batchNo ?? '—'}</div>
            {line.expiryDate && <div className="text-muted-foreground">exp {formatExpiry(line.expiryDate)}</div>}
          </>
        ),
      },
      {
        id: 'qty',
        header: 'Qty',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: line } }) => (
          <>
            {showQty(line.qty, unitByLine.get(line.key) ?? {})}
            {line.returnedQty > 0 && (
              <div className="text-[11px] font-normal text-warning-emphasis">
                {showQty(line.returnedQty, unitByLine.get(line.key) ?? {})} returned
              </div>
            )}
          </>
        ),
      },
      {
        id: 'totalAmount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: line } }) => money(line.totalAmount),
      },
    ],
    [unitByLine],
  );

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">{name}</h2>
          <p className="text-xs text-muted-foreground tabular-nums">
            {String(profile.customer.code ?? '—')}
            {profile.customer.mobile ? ` · ${String(profile.customer.mobile)}` : ''}
          </p>
        </div>
        <Link
          href={`/customer-history?patient=${encodeURIComponent(patientId)}`}
          className="text-xs font-bold text-primary-emphasis hover:underline"
        >
          Full customer history
        </Link>
      </section>

      {clinicalAlertLine(profile.clinicalAlerts) && (
        <Notice tone="danger" className="font-medium">
          {clinicalAlertLine(profile.clinicalAlerts)}
        </Notice>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Medicines" value={count(history.length)} note="Distinct items bought" />
        <Tile label="Units" value={count(totalUnits)} note={`Across ${count(profile.bills.length)} bills`} />
        <Tile
          label="Due or overdue"
          value={count(dueCount)}
          note="Refills due within a week"
          tone={dueCount > 0 ? 'text-warning-emphasis' : 'text-foreground'}
        />
        <Tile label="Last visit" value={formatDate(history.map((row) => row.lastBoughtOn).sort().at(-1) ?? null)} note="Latest bill" />
      </div>

      {tab === 'lines' && (
        <>
          <Notice tone="muted" icon={ListChecks}>
            Lines from the latest {count(billIds.length)} bill{billIds.length === 1 ? '' : 's'}
            {profile.bills.length > billIds.length ? ` of ${count(profile.bills.length)}` : ''}. Quantities are as
            billed after any edit; returned units are shown beside them. The prescriber is not part of what this screen
            can read per line.
          </Notice>
          {failedBills > 0 && (
            <Notice tone="warning">
              {count(failedBills)} bill{failedBills === 1 ? '' : 's'} could not be opened and {failedBills === 1 ? 'is' : 'are'} left out.
            </Notice>
          )}
        </>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder={tab === 'medicines' ? 'Medicine…' : 'Medicine, batch or invoice…'}
          filters={
            <div className="w-full sm:w-80">
              <Segmented<Tab>
                ariaLabel="History view"
                options={[
                  { value: 'medicines', label: 'By medicine' },
                  { value: 'lines', label: 'Every dispensing' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </div>
          }
          isFiltered={search.trim() !== ''}
          onReset={() => setSearch('')}
          onRefresh={onRefresh}
          isRefreshing={tab === 'lines' && isLinesLoading}
          actions={
            <button onClick={exportCsv} disabled={!canExport} className={buttonClass.secondary}>
              <Download className="w-4 h-4" /> Export CSV
            </button>
          }
        />

        {tab === 'medicines' ? (
          <DataTable
            columns={medicineColumns}
            data={medicinePage.pageRows}
            getRowId={(row) => row.medicineId || row.medicineName}
            noun="medicines"
            total={medicinePage.total}
            page={medicinePage.page}
            pageSize={medicinePage.pageSize}
            onPageChange={medicinePage.setPage}
            onPageSizeChange={medicinePage.setPageSize}
            sort={medicineSort}
            onSort={(column) =>
              setMedicineSort((current) => toggleSort(current, column as MedicineColumn, MEDICINE_DIRECTIONS))
            }
            emptyState={
              history.length === 0 ? 'No medicine has been billed to this patient.' : 'Nothing matches that filter.'
            }
          />
        ) : (
          <DataTable
            columns={lineColumns}
            data={linePage.pageRows}
            getRowId={(line) => line.key}
            loading={isLinesLoading}
            loadingText={`Opening ${count(billIds.length)} bills…`}
            noun="lines"
            total={linePage.total}
            page={linePage.page}
            pageSize={linePage.pageSize}
            onPageChange={linePage.setPage}
            onPageSizeChange={linePage.setPageSize}
            sort={lineSort}
            onSort={(column) => setLineSort((current) => toggleSort(current, column as LineColumn, LINE_DIRECTIONS))}
            emptyState={lines.length === 0 ? 'No dispensing lines.' : 'Nothing matches that filter.'}
          />
        )}
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  note,
  tone = 'text-foreground',
}: {
  label: string;
  value: string;
  note: string;
  tone?: string;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-xl font-black mt-1 tabular-nums ${tone}`}>{value}</div>
      <div className="text-[11px] text-muted-foreground mt-1">{note}</div>
    </div>
  );
}

export default function PatientMedicinesPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading patient medicine history…</div>}>
      <PatientMedicinesScreen />
    </Suspense>
  );
}
