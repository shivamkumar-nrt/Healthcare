'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Banknote, Check, Eye, Loader2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { count, formatDate, money, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePageState } from '@/lib/usePagination';
import { sortParam, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import type { PaginationMeta } from '@/lib/http';
import {
  COD_REMITTANCE_MODES,
  shippingApi,
  type CodOutstanding,
  type CodOutstandingSummaryRow,
  type CodRemittance,
  type CodRemittanceMode,
  type CodRemittanceStatus,
} from '@/lib/api/shippingApi';
import {
  codAgeLabel,
  codRemittancePayload,
  codRemittanceProblems,
  codRemittanceStatusTone,
  codRemittanceTotals,
  emptyCodRemittanceDraft,
  enteredAmount,
  type CodRemittanceDraft,
} from '@/lib/codRemittance';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  buttonClass,
  compactInputClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { KpiTile, StatusChip, TableStateRow, errorText } from '@/app/(app)/sales/invoices/_parts';

const REMITTANCE_STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'Settled', label: 'Settled' },
  { value: 'Short', label: 'Short' },
];

/** The remittance columns the API can sort by (cod-remittance pagination config). */
type RemittanceSortColumn = 'remittedOn' | 'amount' | 'shortfallTotal' | 'updatedAt';

const REMITTANCE_SORT_DIRECTIONS: SortDirections<RemittanceSortColumn> = {
  remittedOn: 'DESC',
  amount: 'DESC',
  shortfallTotal: 'DESC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const REMITTANCE_DEFAULT_SORT: TableSort<RemittanceSortColumn> = { column: 'updatedAt', direction: 'DESC' };

/** The error that stopped a list, in its place - never shown as "nothing here". */
function ErrorText({ error }: { error: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-danger-emphasis">
      <AlertTriangle className="w-4 h-4" /> {error}
    </span>
  );
}

/**
 * Courier COD remittances: the cash couriers collected on delivery and have
 * not paid over yet, recording a remittance when it reaches the bank, and the
 * history of what was recorded.
 *
 * Recording one clears each parcel's bill and posts one Receipt to the books
 * (backend pharmacy.cod-remittance.service.ts); a parcel remitted short keeps
 * the shortfall on its bill as a due.
 */
export function CodRemittancesTab({ branchId, canRecord }: { branchId?: string; canRecord: boolean }) {
  const [summary, setSummary] = useState<CodOutstandingSummaryRow[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState<CodOutstandingSummaryRow | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setSummary(await shippingApi.codOutstandingSummary({ branchId }));
      setError(null);
    } catch (err) {
      setSummary(null);
      setError(errorText(err, 'Outstanding COD could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
    // refreshKey reloads after a remittance is recorded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId, refreshKey]);

  useDebouncedLoadEffect(load, [load], 0);

  const rows = summary ?? [];
  const parcels = rows.reduce((sum, row) => sum + row.parcels, 0);
  const outstanding = rows.reduce((sum, row) => sum + row.codTotal, 0);

  const columns = useMemo<ColumnDef<CodOutstandingSummaryRow>[]>(() => {
    const list: ColumnDef<CodOutstandingSummaryRow>[] = [
      {
        id: 'courierName',
        header: 'Courier',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.courierName,
      },
      {
        id: 'parcels',
        header: 'Parcels',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.parcels),
      },
      {
        id: 'codTotal',
        header: 'COD outstanding',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.codTotal),
      },
      {
        id: 'oldestDeliveredAt',
        header: 'Oldest delivered',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (row.oldestDeliveredAt ? formatDate(row.oldestDeliveredAt) : '—'),
      },
    ];
    if (canRecord) {
      list.push({
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <button onClick={() => setRecording(row)} className={smallButtonClass.primary}>
            <Banknote className="w-3.5 h-3.5" /> Record remittance
          </button>
        ),
      });
    }
    return list;
  }, [canRecord]);

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <KpiTile
          label="Couriers holding COD"
          value={summary ? count(rows.length) : '—'}
          tone="text-warning-emphasis"
        />
        <KpiTile label="Parcels not remitted" value={summary ? count(parcels) : '—'} tone="text-info-emphasis" />
        <KpiTile
          label="COD outstanding"
          value={summary ? money(outstanding) : '—'}
          tone="text-danger-emphasis"
          hint="Delivered, cash with the courier"
        />
      </div>

      <div className="space-y-3">
        <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />

        <DataTable
          columns={columns}
          data={error ? [] : rows}
          getRowId={(row) => row.courierId}
          loading={isLoading}
          noun="couriers"
          emptyState={
            error ? (
              <ErrorText error={error} />
            ) : (
              'No courier is holding COD cash. Delivered COD parcels show here until their remittance is recorded.'
            )
          }
        />
      </div>

      <RemittanceHistory couriers={rows} refreshKey={refreshKey} />

      {recording && (
        <RecordRemittanceModal
          courier={recording}
          branchId={branchId}
          onClose={() => setRecording(null)}
          onSaved={() => {
            setRecording(null);
            setRefreshKey((key) => key + 1);
          }}
        />
      )}
    </>
  );
}

function RemittanceHistory({ couriers, refreshKey }: { couriers: CodOutstandingSummaryRow[]; refreshKey: number }) {
  const [courierId, setCourierId] = useState('');
  const [status, setStatus] = useState<CodRemittanceStatus | ''>('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePersistentSort('shipping.cod.remittances', REMITTANCE_DEFAULT_SORT, REMITTANCE_SORT_DIRECTIONS);
  const pageState = usePageState(`${courierId}|${status}|${search.trim()}|${sortParam(sort)}`);
  const [rows, setRows] = useState<CodRemittance[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [courierOptions, setCourierOptions] = useState<Array<{ id: string; name: string }>>([]);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [page, allCouriers] = await Promise.all([
        shippingApi.listRemittances({
          courierId: courierId || undefined,
          status,
          search,
          page: pageState.page,
          limit: pageState.pageSize,
          sortBy: sortParam(sort),
        }),
        shippingApi.listCouriers({ includeInactive: true }).catch(() => []),
      ]);
      setRows(page.data);
      setMeta(page.meta);
      setCourierOptions(allCouriers.map((row) => ({ id: row.id, name: row.name })));
      setError(null);
    } catch (err) {
      setRows([]);
      setMeta(null);
      setError(errorText(err, 'The remittance history could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
    // refreshKey reloads after a remittance is recorded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courierId, status, search, sort, pageState.page, pageState.pageSize, refreshKey]);

  useDebouncedLoadEffect(load, [load], 250);

  const options = courierOptions.length
    ? courierOptions
    : couriers.map((row) => ({ id: row.courierId, name: row.courierName }));

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as RemittanceSortColumn, REMITTANCE_SORT_DIRECTIONS));

  const isFiltered = courierId !== '' || status !== '' || search.trim() !== '';
  const resetFilters = () => {
    setCourierId('');
    setStatus('');
    setSearch('');
  };

  const columns = useMemo<ColumnDef<CodRemittance>[]>(
    () => [
      {
        id: 'remittedOn',
        header: 'Remitted on',
        enableSorting: true,
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.remittedOn),
      },
      {
        id: 'courier',
        header: 'Courier / reference',
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">{row.courierName}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {row.remittanceRef} • {row.mode}
            </div>
          </>
        ),
      },
      {
        id: 'parcels',
        header: 'Parcels',
        meta: { align: 'right', className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.parcels),
      },
      {
        id: 'amount',
        header: 'Received',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.amount),
      },
      {
        id: 'shortfallTotal',
        header: 'Short',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) =>
          row.shortfallTotal > 0 ? <span className="text-warning-emphasis">{money(row.shortfallTotal)}</span> : '—',
      },
      {
        id: 'status',
        header: 'Status',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: row } }) => (
          <StatusChip tone={codRemittanceStatusTone(row.status)}>{row.status}</StatusChip>
        ),
      },
      {
        id: 'voucherNo',
        header: 'Voucher',
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) =>
          row.voucherNo ?? <span className="text-muted-foreground">Not in the books yet</span>,
      },
      dateModifiedColumn<CodRemittance>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: row } }) => (
          <button onClick={() => setViewing(row.id)} className={smallButtonClass.secondary}>
            <Eye className="w-3.5 h-3.5" /> View
          </button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-3">
      <div className="text-[13px] font-semibold text-muted-foreground">Remittances recorded</div>
      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="UTR or remittance reference…"
        filters={
          <>
            <DataTableFilter
              label="Courier"
              value={courierId}
              onChange={setCourierId}
              options={[
                { value: '', label: 'Any courier' },
                ...options.map((option) => ({ value: option.id, label: option.name })),
              ]}
            />
            <DataTableFilter
              label="Status"
              value={status}
              onChange={(value) => setStatus(value as CodRemittanceStatus | '')}
              options={REMITTANCE_STATUS_OPTIONS}
              className="w-full sm:w-36"
            />
          </>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.id}
        loading={isLoading}
        noun="remittances"
        total={meta?.totalItems ?? rows.length}
        page={pageState.page}
        pageSize={pageState.pageSize}
        onPageChange={pageState.setPage}
        onPageSizeChange={pageState.setPageSize}
        sort={sort}
        onSort={onSort}
        emptyState={
          error ? (
            <ErrorText error={error} />
          ) : isFiltered ? (
            'No remittance matches these filters.'
          ) : (
            'No remittance recorded yet.'
          )
        }
      />

      {viewing && <RemittanceDetailModal id={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function RecordRemittanceModal({
  courier,
  branchId,
  onClose,
  onSaved,
}: {
  courier: CodOutstandingSummaryRow;
  branchId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const today = todayIso();
  const [outstanding, setOutstanding] = useState<CodOutstanding | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<CodRemittanceDraft>(() => emptyCodRemittanceDraft(today));
  const [touched, setTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setOutstanding(await shippingApi.codOutstanding(courier.courierId, { branchId }));
      setLoadError(null);
    } catch (err) {
      setOutstanding(null);
      setLoadError(errorText(err, 'The courier’s parcels could not be loaded.'));
    }
  }, [courier.courierId, branchId]);

  useDebouncedLoadEffect(load, [load], 0);

  const rows = outstanding?.rows ?? [];
  const problems = codRemittanceProblems(draft, rows, today);
  const hasProblems = Object.keys(problems).length > 0;
  const totals = codRemittanceTotals(draft, rows);
  const show = (key: string) => (touched ? problems[key] : undefined);
  const allSelected = rows.length > 0 && rows.every((row) => draft.selected[row.deliveryId]);

  const toggle = (deliveryId: string, on: boolean) =>
    setDraft((current) => ({ ...current, selected: { ...current.selected, [deliveryId]: on } }));
  const toggleAll = (on: boolean) =>
    setDraft((current) => ({
      ...current,
      selected: Object.fromEntries(rows.map((row) => [row.deliveryId, on])),
    }));

  const save = async () => {
    setTouched(true);
    if (hasProblems) return;
    setIsSaving(true);
    const saved = await toast.run(
      () => shippingApi.recordRemittance(codRemittancePayload(courier.courierId, draft, rows)),
      {
        success: (row) =>
          `${money(row.amount)} from ${row.courierName} recorded${
            row.shortfallTotal > 0 ? `; ${money(row.shortfallTotal)} short stays due on the bills` : ''
          }.`,
        failure: 'Could not record the remittance.',
      },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title={`Record remittance — ${courier.courierName}`}
      description="Tick the parcels this transfer covers and enter what the courier paid for each. A parcel paid short keeps the difference on its bill as a due."
      icon={Banknote}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving || !outstanding}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Record {totals.remitted > 0 ? money(totals.remitted) : 'remittance'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={4}>
          <Field label="UTR / reference" required span={2} hint={show('remittanceRef')}>
            <input
              value={draft.remittanceRef}
              onChange={(event) => setDraft((current) => ({ ...current, remittanceRef: event.target.value }))}
              maxLength={80}
              placeholder="As it appears on the bank statement"
              className={inputClass}
            />
          </Field>
          <Field label="Received on" required hint={show('remittedOn')}>
            <input
              type="date"
              value={draft.remittedOn}
              max={today}
              onChange={(event) => setDraft((current) => ({ ...current, remittedOn: event.target.value }))}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Mode">
            <SelectBox
              value={draft.mode}
              onChange={(value) => setDraft((current) => ({ ...current, mode: value as CodRemittanceMode }))}
            >
              {COD_REMITTANCE_MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Notes" span={4}>
            <textarea
              value={draft.notes}
              onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
              maxLength={1000}
              className={textareaClass}
            />
          </Field>
        </FormGrid>

        {loadError ? (
          <Notice tone="danger">{loadError}</Notice>
        ) : (
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="overflow-x-auto max-h-[45vh]">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-background">
                  <tr className="text-[11px] font-bold text-muted-foreground border-b border-border">
                    <th className="py-2 px-3 w-8">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(event) => toggleAll(event.target.checked)}
                        aria-label="Tick every parcel"
                      />
                    </th>
                    <th className="py-2 px-3">Parcel</th>
                    <th className="py-2 px-3">Bill</th>
                    <th className="py-2 px-3">Delivered</th>
                    <th className="py-2 px-3 text-right">COD</th>
                    <th className="py-2 px-3 text-right">Bill due</th>
                    <th className="py-2 px-3 text-right w-36">Remitted</th>
                    <th className="py-2 px-3 text-right">Short</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {!outstanding || rows.length === 0 ? (
                    <TableStateRow
                      colSpan={8}
                      isLoading={!outstanding}
                      error={null}
                      empty="This courier has no delivered COD parcel waiting to be remitted."
                    />
                  ) : (
                    rows.map((row) => {
                      const on = Boolean(draft.selected[row.deliveryId]);
                      const amount = on ? enteredAmount(draft, row) : null;
                      const short = on && amount !== null ? Math.max(0, row.codAmount - amount) : 0;
                      const problem = show(row.deliveryId);
                      return (
                        <tr key={row.deliveryId} className={`text-foreground align-top ${on ? '' : 'opacity-70'}`}>
                          <td className="py-2 px-3">
                            <input
                              type="checkbox"
                              checked={on}
                              onChange={(event) => toggle(row.deliveryId, event.target.checked)}
                              aria-label={`Include ${row.code}`}
                            />
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold tabular-nums">{row.code}</div>
                            <div className="text-[11px] text-muted-foreground tabular-nums">{row.awbNumber ?? '—'}</div>
                          </td>
                          <td className="py-2 px-3 tabular-nums">{row.invoiceNumber ?? '—'}</td>
                          <td className="py-2 px-3 tabular-nums whitespace-nowrap">
                            {row.deliveredAt ? formatDate(row.deliveredAt) : '—'}
                            <div className="text-[11px] text-muted-foreground">{codAgeLabel(row.ageDays)}</div>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{money(row.codAmount)}</td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <span className={row.saleDue < row.codAmount ? 'text-warning-emphasis' : ''}>
                              {money(row.saleDue)}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              inputMode="decimal"
                              value={draft.amounts[row.deliveryId] ?? ''}
                              disabled={!on}
                              placeholder={row.remittable.toFixed(2)}
                              onChange={(event) =>
                                setDraft((current) => ({
                                  ...current,
                                  amounts: { ...current.amounts, [row.deliveryId]: event.target.value },
                                }))
                              }
                              aria-label={`Remitted for ${row.code}`}
                              className={`${compactInputClass} text-right tabular-nums`}
                            />
                            {problem && <div className="mt-1 text-[11px] text-danger-emphasis">{problem}</div>}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            {short > 0 ? <span className="text-warning-emphasis">{money(short)}</span> : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {rows.length > 0 && (
                  <tfoot>
                    <tr className="border-t border-border bg-background font-bold text-foreground">
                      <td className="py-2 px-3" colSpan={4}>
                        {count(totals.parcels)} parcel{totals.parcels === 1 ? '' : 's'} ticked
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">{money(totals.codTotal)}</td>
                      <td />
                      <td className="py-2 px-3 text-right tabular-nums">{money(totals.remitted)}</td>
                      <td className="py-2 px-3 text-right tabular-nums">
                        {totals.shortfall > 0 ? money(totals.shortfall) : '—'}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}
        {outstanding?.truncated && (
          <Notice tone="info">Showing the oldest 500 parcels. Record this remittance, then the rest will show.</Notice>
        )}
        {show('lines') && <Notice tone="warning">{show('lines')}</Notice>}
        <Notice tone="info">
          Posts one Receipt to the books: the bank debited with what arrived, each bill&rsquo;s customer credited. A
          blank amount means the parcel was paid in full.
        </Notice>
      </div>
    </Modal>
  );
}

function RemittanceDetailModal({ id, onClose }: { id: string; onClose: () => void }) {
  const [remittance, setRemittance] = useState<CodRemittance | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRemittance(await shippingApi.remittance(id));
      setError(null);
    } catch (err) {
      setError(errorText(err, 'The remittance could not be loaded.'));
    }
  }, [id]);

  useDebouncedLoadEffect(load, [load], 0);

  const lines = remittance?.lines ?? [];

  return (
    <Modal
      title={remittance ? `${remittance.courierName} — ${remittance.remittanceRef}` : 'Remittance'}
      description={
        remittance
          ? `${formatDate(remittance.remittedOn)} • ${remittance.mode}${
              remittance.voucherNo ? ` • ${remittance.voucherNo}` : ''
            }`
          : undefined
      }
      icon={Banknote}
      size="lg"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={buttonClass.secondary}>
          Close
        </button>
      }
    >
      <div className="space-y-4">
        {remittance?.notes && <Notice tone="info">{remittance.notes}</Notice>}
        <div className="rounded-xl border border-border overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[11px] font-bold text-muted-foreground bg-background border-b border-border">
                <th className="py-2 px-3">Parcel</th>
                <th className="py-2 px-3">Bill</th>
                <th className="py-2 px-3 text-right">COD</th>
                <th className="py-2 px-3 text-right">Remitted</th>
                <th className="py-2 px-3 text-right">Short</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {error || !remittance || lines.length === 0 ? (
                <TableStateRow colSpan={5} isLoading={!remittance && !error} error={error} empty="No parcels on it." />
              ) : (
                lines.map((line) => (
                  <tr key={line.id} className="text-foreground">
                    <td className="py-2 px-3">
                      <div className="font-semibold tabular-nums">{line.deliveryCode}</div>
                      <div className="text-[11px] text-muted-foreground tabular-nums">{line.awbNumber ?? '—'}</div>
                    </td>
                    <td className="py-2 px-3 tabular-nums">{line.invoiceNumber ?? '—'}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{money(line.codAmount)}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold">{money(line.amountRemitted)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {line.shortfall > 0 ? <span className="text-warning-emphasis">{money(line.shortfall)}</span> : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {remittance && lines.length > 0 && (
              <tfoot>
                <tr className="border-t border-border bg-background font-bold text-foreground">
                  <td className="py-2 px-3" colSpan={2}>
                    Total
                  </td>
                  <td className="py-2 px-3 text-right tabular-nums">{money(remittance.codDueTotal)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">{money(remittance.amount)}</td>
                  <td className="py-2 px-3 text-right tabular-nums">
                    {remittance.shortfallTotal > 0 ? money(remittance.shortfallTotal) : '—'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {remittance && remittance.shortfallTotal > 0 && (
          <Notice tone="warning">
            {money(remittance.shortfallTotal)} was not remitted and stays due on the bills above. Collect it or take it
            up with the courier.
          </Notice>
        )}
      </div>
    </Modal>
  );
}
