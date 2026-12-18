'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { CreditCard, Lock, Plus, Trash2 } from 'lucide-react';
import { Field, FormGrid, Modal, SelectBox, Toggle, buttonClass, compactInputClass, inputClass, smallButtonClass } from '@/components/ui/form';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { financeApi } from '@/lib/pharmacyApi';
import { count, formatDate, money, startOfMonthIso, todayIso, toNumber } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { voucherLineProblem, voucherPermissionHelp } from '@/lib/vouchers';
import { usePagedRows } from '@/lib/usePagination';
import { sortRows } from '@/lib/accountsBooks';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';

const VOUCHER_TYPES = ['Payment', 'Receipt', 'Contra', 'Journal'] as const;
const VOUCHER_TYPE_OPTIONS = VOUCHER_TYPES.map((type) => ({ value: type, label: type }));
const INSTRUMENTS = ['Cash', 'Cheque', 'NEFT', 'RTGS', 'IMPS', 'UPI', 'Card'] as const;

interface Ledger {
  id: string;
  name: string;
  code: string | null;
  group: string;
}

interface Voucher {
  id: string;
  voucherNo: string | null;
  voucherType: string;
  voucherDate: string;
  status: string;
  narration: string | null;
  referenceNo: string | null;
  instrument: string | null;
  totalDebit: number;
  totalCredit: number;
  /** Last change to the record, for the Date modified column. */
  updatedAt?: string;
}

type VoucherSortColumn = 'voucher' | 'amount' | 'updatedAt';

const VOUCHER_SORT_DIRECTIONS: SortDirections<VoucherSortColumn> = {
  voucher: 'DESC',
  amount: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_SORT: TableSort<VoucherSortColumn> = { column: 'updatedAt', direction: 'DESC' };

/** The value a voucher sorts by in `column`: its date, its amount, or its last change. */
function voucherSortValue(voucher: Voucher, column: VoucherSortColumn): string | number | null {
  if (column === 'voucher') return voucher.voucherDate;
  if (column === 'amount') return toNumber(voucher.totalDebit);
  return Date.parse(voucher.updatedAt ?? '') || null;
}

interface DraftLine {
  key: string;
  ledgerAccountId: string;
  debit: number;
  credit: number;
}

const STATUS_TONE: Record<string, string> = {
  Draft: 'bg-muted text-foreground border-border',
  Posted: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-danger/20 text-danger-emphasis border-danger/40',
  Verified: 'bg-primary/20 text-primary-emphasis border-primary/40',
};

/**
 * Money out that is not stock.
 *
 * Rent, electricity, courier, staff advances — recorded as double-entry
 * vouchers so they land in the same books as everything else rather than in a
 * separate spreadsheet nobody reconciles.
 */
export default function ExpensesPage() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');
  // Reading the books and writing to them are separate grants.
  const canRecord = hasAccess('CAN_RECORD_PAYMENTS');
  const permissionHelp = voucherPermissionHelp(currentUser?.role);

  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [dateFrom, setDateFrom] = useState(startOfMonthIso());
  const [dateTo, setDateTo] = useState(todayIso());
  const [voucherType, setVoucherType] = useState<string>('Payment');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const [voucherRows, ledgerRows] = await Promise.all([
      // The API's own ceiling. At 200 a busy month's list - and the total
      // below, which is summed from it - stopped short without saying so.
      financeApi.vouchers({ from: dateFrom, to: dateTo, voucherType, limit: 2000 }),
      financeApi.ledgers(),
    ]);
    setVouchers(voucherRows as unknown as Voucher[]);
    setLedgers(ledgerRows as unknown as Ledger[]);
    setIsLoading(false);
  }, [canView, dateFrom, dateTo, voucherType]);

  useLoadEffect(load, [load]);

  const [sort, setSort] = usePersistentSort('expenses.vouchers', DEFAULT_SORT, VOUCHER_SORT_DIRECTIONS);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as VoucherSortColumn, VOUCHER_SORT_DIRECTIONS));
  const sorted = useMemo(
    () => sortRows(vouchers, (voucher) => voucherSortValue(voucher, sort.column), sort.direction),
    [vouchers, sort],
  );
  const paged = usePagedRows(sorted, `${voucherType}|${dateFrom}|${dateTo}|${sort.column}|${sort.direction}`);

  const post = useCallback(
    async (voucher: Voucher) => {
      const done = await toast.run(() => financeApi.postVoucher(voucher.id), {
        success: `${voucher.voucherNo ?? 'Voucher'} posted to the books.`,
        failure: 'Posting was refused.',
        forbidden: permissionHelp,
      });
      if (done !== null) void load();
    },
    [toast, permissionHelp, load],
  );

  const isFiltered = voucherType !== 'Payment' || dateFrom !== startOfMonthIso() || dateTo !== todayIso();
  const resetFilters = () => {
    setVoucherType('Payment');
    setDateFrom(startOfMonthIso());
    setDateTo(todayIso());
  };

  const columns = useMemo<ColumnDef<Voucher>[]>(
    () => [
      {
        id: 'voucher',
        header: 'Voucher',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: voucher } }) => (
          <>
            <div className="text-warning-emphasis font-bold">{voucher.voucherNo ?? 'Draft'}</div>
            <div className="text-[11px] text-muted-foreground">
              {voucher.voucherType} &bull; {formatDate(voucher.voucherDate)}
            </div>
          </>
        ),
      },
      {
        id: 'narration',
        header: 'Narration',
        meta: { className: 'text-xs text-foreground min-w-48', wrap: true },
        cell: ({ row: { original: voucher } }) => voucher.narration ?? '—',
      },
      {
        id: 'referenceNo',
        header: 'Reference',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: voucher } }) => voucher.referenceNo ?? '—',
      },
      {
        id: 'instrument',
        header: 'Instrument',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: voucher } }) => voucher.instrument ?? '—',
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: voucher } }) => (
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-black ${
              STATUS_TONE[voucher.status] ?? 'bg-muted text-foreground border-border'
            }`}
          >
            {voucher.status}
          </span>
        ),
      },
      {
        id: 'amount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: voucher } }) => money(voucher.totalDebit),
      },
      dateModifiedColumn<Voucher>((voucher) => voucher.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Action',
        meta: { align: 'center' },
        cell: ({ row: { original: voucher } }) =>
          voucher.status === 'Draft' && canRecord ? (
            <button
              onClick={() => void post(voucher)}
              className={smallButtonClass.primary}
            >
              Post
            </button>
          ) : (
            <span className="text-[11px] text-muted-foreground">—</span>
          ),
      },
    ],
    [canRecord, post],
  );

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Accounting is not part of your role</h2>
      </div>
    );
  }

  // A cancelled voucher is kept for the record but moved no money, so it is
  // listed and not added up.
  const total = vouchers
    .filter((voucher) => voucher.status !== 'Cancelled')
    .reduce((sum, voucher) => sum + toNumber(voucher.totalDebit), 0);

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-warning/10 border border-warning/30 rounded-xl text-warning-emphasis">
            <CreditCard className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Expenses &amp; vouchers</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Non-stock money movement, recorded as double entry.
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsCreateOpen(true)}
          disabled={!canRecord}
          title={canRecord ? undefined : permissionHelp}
          className={buttonClass.primary}
        >
          {canRecord ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />} New voucher
        </button>
      </div>

      {!canRecord && (
        <div
          role="note"
          className="glass-panel p-3 rounded-xl border border-warning/40 bg-warning/5 text-xs flex gap-2"
        >
          <Lock className="w-4 h-4 text-warning-emphasis shrink-0 mt-0.5" />
          <span className="text-foreground">{permissionHelp}</span>
        </div>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <>
              <DataTableFilter
                label="Voucher type"
                value={voucherType}
                onChange={setVoucherType}
                options={VOUCHER_TYPE_OPTIONS}
                className="w-full sm:w-36"
              />
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(event) => setDateFrom(event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  onChange={(event) => setDateTo(event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <span className="tabular-nums text-[13px] text-muted-foreground">
              {count(vouchers.length)} vouchers &bull;{' '}
              <span className="text-warning-emphasis font-bold">{money(total)}</span>
            </span>
          }
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(voucher) => voucher.id}
          loading={isLoading}
          loadingText="Loading vouchers…"
          noun="vouchers"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState="No vouchers in this window."
        />
      </div>

      {isCreateOpen && (
        <VoucherModal
          ledgers={ledgers}
          permissionHelp={permissionHelp}
          onClose={() => setIsCreateOpen(false)}
          onSaved={() => {
            setIsCreateOpen(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

function VoucherModal({
  ledgers,
  permissionHelp,
  onClose,
  onSaved,
}: {
  ledgers: Ledger[];
  /** Said instead of a bare "Permission denied" if the save is refused. */
  permissionHelp: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { activeBranch } = useRBAC();
  const [isSaving, setIsSaving] = useState(false);
  const [voucherType, setVoucherType] = useState<string>('Payment');
  const [voucherDate, setVoucherDate] = useState(todayIso());
  const [narration, setNarration] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [instrument, setInstrument] = useState<string>('Cash');
  const [postNow, setPostNow] = useState(true);
  const [lines, setLines] = useState<DraftLine[]>([
    { key: 'l1', ledgerAccountId: '', debit: 0, credit: 0 },
    { key: 'l2', ledgerAccountId: '', debit: 0, credit: 0 },
  ]);

  const totalDebit = lines.reduce((sum, line) => sum + (line.debit || 0), 0);
  const totalCredit = lines.reduce((sum, line) => sum + (line.credit || 0), 0);
  const balanced = Math.abs(totalDebit - totalCredit) < 0.005 && totalDebit > 0;

  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!balanced) {
      toast.error('Debits and credits must agree before a voucher can be saved.');
      return;
    }
    if (lines.some((line) => !line.ledgerAccountId)) {
      toast.error('Every line needs a ledger.');
      return;
    }
    const lineProblem = voucherLineProblem(lines);
    if (lineProblem) {
      toast.error(lineProblem);
      return;
    }

    setIsSaving(true);
    const saved = await toast.run(
      () =>
        financeApi.createVoucher({
          voucherType,
          voucherDate,
          narration: narration.trim() || undefined,
          referenceNo: referenceNo.trim() || undefined,
          instrument,
          post: postNow,
          ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
          lines: lines.map((line) => ({
            ledgerAccountId: line.ledgerAccountId,
            debit: line.debit || 0,
            credit: line.credit || 0,
          })),
        }),
      {
        success: 'Voucher saved.',
        failure: 'Could not save the voucher.',
        forbidden: permissionHelp,
      },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title="New voucher"
      description="Debits and credits must agree before it can be saved."
      icon={CreditCard}
      tone="warning"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="submit"
            form="voucher-form"
            disabled={isSaving || !balanced}
            className={buttonClass.primary}
          >
            {isSaving ? 'Saving…' : 'Save voucher'}
          </button>
        </>
      }
    >
      <form id="voucher-form" onSubmit={submit} className="space-y-5">
        <FormGrid columns={4}>
          <Field label="Type">
            <SelectBox value={voucherType} onChange={setVoucherType}>
              {VOUCHER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Date">
            <input
              type="date"
              value={voucherDate}
              onChange={(event) => setVoucherDate(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Instrument">
            <SelectBox value={instrument} onChange={setInstrument}>
              {INSTRUMENTS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Reference">
            <input
              value={referenceNo}
              onChange={(event) => setReferenceNo(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Narration" span={4}>
            <input
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              placeholder="e.g. September shop rent"
              className={inputClass}
            />
          </Field>
        </FormGrid>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-foreground">Entries</span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { key: `l${Date.now()}`, ledgerAccountId: '', debit: 0, credit: 0 },
                ])
              }
              className={smallButtonClass.secondary}
            >
              <Plus className="h-3.5 w-3.5" /> Add line
            </button>
          </div>

          <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5">
            {lines.map((line) => (
              <div key={line.key} className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <SelectBox
                    compact
                    value={line.ledgerAccountId}
                    onChange={(value) => update(line.key, { ledgerAccountId: value })}
                    aria-label="Ledger"
                  >
                    <option value="">Select a ledger…</option>
                    {ledgers.map((ledger) => (
                      <option key={ledger.id} value={ledger.id}>
                        {ledger.name} ({ledger.group})
                      </option>
                    ))}
                  </SelectBox>
                </div>
                <div className="w-28 shrink-0">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.debit || ''}
                    onChange={(event) =>
                      update(line.key, { debit: Number(event.target.value) || 0, credit: 0 })
                    }
                    placeholder="Debit"
                    aria-label="Debit"
                    className={`${compactInputClass} text-right tabular-nums text-success-emphasis`}
                  />
                </div>
                <div className="w-28 shrink-0">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.credit || ''}
                    onChange={(event) =>
                      update(line.key, { credit: Number(event.target.value) || 0, debit: 0 })
                    }
                    placeholder="Credit"
                    aria-label="Credit"
                    className={`${compactInputClass} text-right tabular-nums text-warning-emphasis`}
                  />
                </div>
                {lines.length > 2 && (
                  <button
                    type="button"
                    aria-label="Remove line"
                    onClick={() => setLines((prev) => prev.filter((row) => row.key !== line.key))}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-danger-emphasis transition-colors hover:bg-danger/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div
            className={`flex justify-between px-1 text-[13px] font-semibold tabular-nums ${
              balanced ? 'text-success-emphasis' : 'text-danger-emphasis'
            }`}
          >
            <span>Debit {money(totalDebit)}</span>
            <span>Credit {money(totalCredit)}</span>
            <span>{balanced ? 'Balanced' : 'Out of balance'}</span>
          </div>
        </div>

        <Toggle label="Post to the books straight away" on={postNow} onChange={setPostNow} />
      </form>
    </Modal>
  );
}
