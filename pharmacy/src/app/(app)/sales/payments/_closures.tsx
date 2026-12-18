'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, CalendarCheck, Check, Loader2, Lock, RotateCcw } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  salesDeliveryApi,
  type CashClosure,
  type CashClosurePreview,
  type CashClosureRegister,
} from '@/lib/api/salesDeliveryApi';
import {
  CASH_DENOMINATIONS,
  closureVariance,
  denominationPayload,
  denominationTotal,
  effectiveOpeningFloat,
  needsOpeningFloat,
  varianceLabel,
  varianceNeedsReason,
} from '@/lib/salesDelivery';
import { count, daysAgoIso, formatDate, formatDateTime, money, toNumber, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { sortRows } from '@/lib/analyticsReports';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  Segmented,
  buttonClass,
  compactInputClass,
  inputClass,
  labelTextClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { errorText, KpiTile } from '../invoices/_parts';

/** The closure entity comes back whole, `updatedAt` included. */
type ClosureRow = CashClosure & { updatedAt?: string };

/** The register is held whole, so the page sorts it; these columns can be clicked. */
type ClosureSortColumn = 'businessDate' | 'updatedAt';

const CLOSURE_SORT_DIRECTIONS: SortDirections<ClosureSortColumn> = { businessDate: 'DESC', updatedAt: 'DESC' };

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const CLOSURE_DEFAULT_SORT: TableSort<ClosureSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function closureSortValue(row: ClosureRow, column: ClosureSortColumn): number | null {
  const value = column === 'businessDate' ? row.businessDate : (row.updatedAt ?? row.closedAt);
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? null : time;
}

/**
 * The closure register: each day's drawer count against what it should have
 * held, and the way to close today or reopen a day that was miscounted.
 *
 * The expected figure and the variance are worked out on the server from
 * figures it froze itself; the dialog shows its own arithmetic only as a
 * preview, and the saved row is the answer.
 */
export default function ClosuresTab() {
  const { activeBranch, activePharmacyId, allCounters, hasAccess } = useRBAC();
  const toast = useToast();
  // Closing and reopening take the payment grant alone (pharmacy.controller.ts `cash-closures`).
  const canClose = hasAccess('CAN_RECORD_PAYMENTS');

  // The same last 30 days as the register and Invoices.
  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [register, setRegister] = useState<CashClosureRegister | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [reopening, setReopening] = useState<CashClosure | null>(null);
  // Reopened counts are kept on the server; listed on request, never totalled.
  const [showReopened, setShowReopened] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setRegister(await salesDeliveryApi.listCashClosures({ dateFrom, dateTo, includeReopened: showReopened }));
      setError(null);
    } catch (err) {
      setRegister(null);
      setError(errorText(err, 'The closure register could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, showReopened]);

  useDebouncedLoadEffect(load, [load], 200);

  const counterName = useMemo(() => {
    const names = new Map(allCounters.map((counter) => [counter.id, counter.name]));
    return (id: string | null) => (id ? (names.get(id) ?? 'Another counter') : 'Whole branch');
  }, [allCounters]);

  const [sort, setSort] = usePersistentSort('sales.payments.closures', CLOSURE_DEFAULT_SORT, CLOSURE_SORT_DIRECTIONS);
  const rows = useMemo<ClosureRow[]>(() => register?.rows ?? [], [register]);
  const standingCount = rows.filter((row) => !row.reopened).length;
  const reopenedCount = register?.totals.reopenedCount ?? rows.length - standingCount;
  const shown = useMemo(
    () => sortRows(rows, (row) => closureSortValue(row, sort.column), sort.direction),
    [rows, sort],
  );
  const paged = usePagedRows(shown, `${dateFrom}|${dateTo}|${showReopened}|${sort.column}:${sort.direction}`);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as ClosureSortColumn, CLOSURE_SORT_DIRECTIONS));

  const isFiltered = dateFrom !== daysAgoIso(30) || dateTo !== todayIso() || showReopened;
  const resetFilters = () => {
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
    setShowReopened(false);
  };

  const columns = useMemo<ColumnDef<ClosureRow>[]>(
    () => [
      {
        id: 'businessDate',
        header: 'Day',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">{formatDate(row.businessDate)}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(row.closedAt)}</div>
            {row.reopened && (
              <div className="text-[11px] font-bold text-warning-emphasis" title={row.reopenReason ?? undefined}>
                Reopened{row.reopenedAt ? ` ${formatDateTime(row.reopenedAt)}` : ''}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'pharmacy',
        header: 'Pharmacy',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => counterName(row.pharmacyId),
      },
      {
        id: 'openingFloat',
        header: 'Float',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.openingFloat),
      },
      {
        id: 'cashCollected',
        header: 'Cash in',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.cashCollected),
      },
      {
        id: 'cashRefunded',
        header: 'Refunded',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.cashRefunded),
      },
      {
        id: 'cashBanked',
        header: 'Banked',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.cashBanked),
      },
      {
        id: 'expectedCash',
        header: 'Expected',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.expectedCash),
      },
      {
        id: 'countedCash',
        header: 'Counted',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => money(row.countedCash),
      },
      {
        id: 'varianceAmount',
        header: 'Variance',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => {
          const variance = varianceLabel(row.varianceAmount);
          return (
            <span className={variance.tone}>
              {toNumber(row.varianceAmount) === 0 ? variance.label : money(row.varianceAmount)}
            </span>
          );
        },
      },
      {
        id: 'varianceReason',
        header: 'Reason',
        meta: { className: 'text-xs text-muted-foreground max-w-56 truncate' },
        cell: ({ row: { original: row } }) => (
          <span title={row.varianceReason ?? ''}>{row.varianceReason ?? '—'}</span>
        ),
      },
      dateModifiedColumn<ClosureRow>((row) => row.updatedAt, { sortable: true }),
      // One action, so a button rather than a menu.
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          canClose && !row.reopened ? (
            <button onClick={() => setReopening(row)} className={smallButtonClass.secondary}>
              <RotateCcw className="w-3.5 h-3.5" /> Reopen
            </button>
          ) : null,
      },
    ],
    [canClose, counterName],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile
          label="Days closed"
          value={register ? count(standingCount) : '—'}
          hint={showReopened && reopenedCount > 0 ? `${count(reopenedCount)} reopened, not totalled` : undefined}
        />
        <KpiTile
          label="Short days"
          value={register ? count(register.totals.shortDays) : '—'}
          tone="text-danger-emphasis"
        />
        <KpiTile
          label="Over days"
          value={register ? count(register.totals.overDays) : '—'}
          tone="text-warning-emphasis"
        />
        <KpiTile
          label="Net variance"
          value={register ? money(register.totals.netVariance) : '—'}
          tone={varianceLabel(register?.totals.netVariance).tone}
          hint="Count of short days matters more"
        />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Closed
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo}
                  onChange={(event) => setDateFrom(event.target.value)}
                  aria-label="Closed from"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom}
                  onChange={(event) => setDateTo(event.target.value)}
                  aria-label="Closed to"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <label className="inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showReopened}
                  onChange={(event) => setShowReopened(event.target.checked)}
                />
                Show reopened
              </label>
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            canClose && (
              <button onClick={() => setIsClosing(true)} className={smallButtonClass.primary}>
                <Lock className="w-3.5 h-3.5" /> Close a day
              </button>
            )
          }
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.id}
          rowClassName={(row) => (row.reopened ? 'text-muted-foreground' : 'text-foreground')}
          loading={isLoading}
          noun="days"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : (
              (register?.note ?? 'No day has been closed in this period.')
            )
          }
        />
      </div>

      {isClosing && (
        <CloseDayModal
          branchId={activeBranch.branchId ?? undefined}
          pharmacyId={activePharmacyId}
          counterLabel={activeBranch.name}
          onClose={() => setIsClosing(false)}
          onDone={() => {
            setIsClosing(false);
            void load();
          }}
        />
      )}
      {reopening && (
        <ReopenModal
          closure={reopening}
          onClose={() => setReopening(null)}
          onDone={async (reason) => {
            const done = await toast.run(() => salesDeliveryApi.reopenDay(reopening.id, reason), {
              success: `${formatDate(reopening.businessDate)} reopened. It can be counted again.`,
              failure: 'Could not reopen the day.',
            });
            if (done) {
              setReopening(null);
              await load();
            }
          }}
        />
      )}
    </div>
  );
}

type CountMode = 'total' | 'notes';

function CloseDayModal({
  branchId,
  pharmacyId,
  counterLabel,
  onClose,
  onDone,
}: {
  branchId: string | undefined;
  pharmacyId: string | undefined;
  counterLabel: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [date, setDate] = useState(todayIso());
  const [preview, setPreview] = useState<CashClosurePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(true);
  const [banked, setBanked] = useState('');
  // Typed only when the day before has no closure to carry the float from.
  const [floatInput, setFloatInput] = useState('');
  const [mode, setMode] = useState<CountMode>('total');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const loadPreview = useCallback(async () => {
    setIsPreviewing(true);
    try {
      setPreview(await salesDeliveryApi.cashClosurePreview({ date, branchId, pharmacyId }));
      setPreviewError(null);
    } catch (err) {
      setPreview(null);
      setPreviewError(errorText(err, 'The expected figure could not be worked out.'));
    } finally {
      setIsPreviewing(false);
    }
  }, [date, branchId, pharmacyId]);

  useLoadEffect(loadPreview, [loadPreview]);

  const countedCash = mode === 'notes' ? denominationTotal(notes) : toNumber(counted);
  const bankedCash = toNumber(banked);
  const asksFloat = Boolean(preview && !preview.existing && needsOpeningFloat(preview));
  const openingFloat = preview ? effectiveOpeningFloat(preview, floatInput) : 0;
  const outcome = preview ? closureVariance({ ...preview, openingFloat }, bankedCash, countedCash) : null;
  const needsReason = Boolean(preview && outcome && varianceNeedsReason(outcome.varianceAmount, preview.varianceTolerance));
  const hasCount = mode === 'notes' ? countedCash > 0 || Object.values(notes).some((value) => value !== '') : counted.trim() !== '';

  const problem = !preview
    ? null
    : preview.existing
      ? 'This day is already closed. Reopen it from the register to count again.'
      : asksFloat && floatInput.trim() === ''
        ? 'Enter the opening float - the change in the drawer this morning (0 if there was none).'
        : !hasCount
        ? 'Enter what was counted in the drawer.'
        : needsReason && !reason.trim()
          ? 'The difference is past the tolerance - say what happened.'
          : null;

  const save = async () => {
    if (!preview || problem) return;
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        salesDeliveryApi.closeDay({
          date,
          branchId,
          pharmacyId,
          ...(mode === 'notes' ? { denominations: denominationPayload(notes) } : { countedCash }),
          cashBanked: bankedCash,
          // Sent only for a day with nothing to carry; the server refuses a restated carried float.
          ...(asksFloat ? { openingFloat } : {}),
          varianceReason: reason.trim() || undefined,
          notes: remarks.trim() || undefined,
        }),
      { success: `${formatDate(date)} closed.`, failure: 'Could not close the day.' },
    );
    setIsSaving(false);
    if (saved) onDone();
  };

  const variance = outcome ? varianceLabel(outcome.varianceAmount) : null;

  return (
    <Modal
      title="Close a day"
      description={`Count the drawer at ${counterLabel}.`}
      icon={CalendarCheck}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!preview || Boolean(problem) || isSaving}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Close the day
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Day" required>
            <input
              type="date"
              value={date}
              max={todayIso()}
              onChange={(event) => setDate(event.target.value || todayIso())}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Cash banked or moved to the safe" hint="Taken out before the count.">
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                step="0.01"
                value={banked}
                onChange={(event) => setBanked(event.target.value)}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
        </FormGrid>

        {isPreviewing ? (
          <p className="text-sm text-muted-foreground flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Working out the expected figure…
          </p>
        ) : previewError ? (
          <Notice tone="danger">{previewError}</Notice>
        ) : preview ? (
          <>
            {preview.existing ? (
              <Notice tone="warning">{preview.note}</Notice>
            ) : asksFloat ? (
              <div className="space-y-3">
                <Notice tone="warning">
                  No closure exists for the day before, so there is no float to carry. Enter the change
                  that was in the drawer this morning.
                </Notice>
                <div className="max-w-xs">
                  <Field label="Opening float" required hint="Enter 0 if the drawer started empty.">
                    <Affix prefix="₹">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={floatInput}
                        onChange={(event) => setFloatInput(event.target.value)}
                        className={`${inputClass} pl-8 tabular-nums`}
                      />
                    </Affix>
                  </Field>
                </div>
              </div>
            ) : null}

            <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
              {[
                ['Opening float', openingFloat],
                ['Cash taken', preview.cashCollected],
                ['Cash refunded', -preview.cashRefunded],
                ['Banked', -bankedCash],
                ['Expected', outcome?.expectedCash ?? 0],
              ].map(([label, value]) => (
                <div key={label as string} className="rounded-lg border border-border bg-muted/30 px-3 py-2">
                  <dt className="text-[11px] text-muted-foreground">{label}</dt>
                  <dd className={`font-bold ${label === 'Expected' ? 'text-primary-emphasis' : 'text-foreground'}`}>
                    {money(value)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        <div>
          <span className={labelTextClass}>Counted</span>
          <Segmented
            ariaLabel="How the drawer was counted"
            options={[
              { value: 'total', label: 'Total' },
              { value: 'notes', label: 'By notes and coins' },
            ]}
            value={mode}
            onChange={setMode}
          />
        </div>

        {mode === 'total' ? (
          <Field label="Cash in the drawer" required>
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                step="0.01"
                value={counted}
                onChange={(event) => setCounted(event.target.value)}
                className={`${inputClass} pl-8 font-semibold tabular-nums`}
              />
            </Affix>
          </Field>
        ) : (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
            {CASH_DENOMINATIONS.map((note) => (
              <Field key={note} label={`₹${note} ×`}>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={notes[String(note)] ?? ''}
                  onChange={(event) => setNotes((current) => ({ ...current, [String(note)]: event.target.value }))}
                  className={`${compactInputClass} tabular-nums`}
                />
              </Field>
            ))}
            <div className="col-span-full text-sm text-foreground tabular-nums">
              Counted <strong>{money(countedCash)}</strong>
            </div>
          </div>
        )}

        {outcome && variance && hasCount && !preview?.existing && (
          <p className={`text-sm font-bold tabular-nums ${variance.tone}`}>
            {variance.label}
            {outcome.varianceAmount !== 0 && ` by ${money(Math.abs(outcome.varianceAmount))}`}
            {preview && !needsReason && outcome.varianceAmount !== 0 && (
              <span className="font-normal text-muted-foreground">
                {' '}
                - within the {money(preview.varianceTolerance)} tolerance
              </span>
            )}
          </p>
        )}

        {needsReason && (
          <Field label="What happened" required>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={1000}
              className={textareaClass}
            />
          </Field>
        )}
        <Field label="Notes">
          <input
            value={remarks}
            onChange={(event) => setRemarks(event.target.value)}
            maxLength={1000}
            className={inputClass}
          />
        </Field>

        {problem && preview && !preview.existing && <Notice tone="muted">{problem}</Notice>}
      </div>
    </Modal>
  );
}

function ReopenModal({
  closure,
  onClose,
  onDone,
}: {
  closure: CashClosure;
  onClose: () => void;
  onDone: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  return (
    <Modal
      title={`Reopen ${formatDate(closure.businessDate)}`}
      description="The original count stays on record; the day can then be counted again."
      icon={RotateCcw}
      tone="warning"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!reason.trim() || isSaving}
            onClick={async () => {
              setIsSaving(true);
              await onDone(reason.trim());
              setIsSaving(false);
            }}
            className={buttonClass.danger}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
            Reopen
          </button>
        </>
      }
    >
      <Field label="Why is it being reopened" required>
        <textarea
          autoFocus
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={1000}
          className={textareaClass}
        />
      </Field>
    </Modal>
  );
}
