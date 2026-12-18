'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  ListTree,
  Lock,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  Toggle,
  buttonClass,
  compactInputClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  accountsApi,
  BANK_GROUP,
  CASH_GROUP,
  VOUCHER_INSTRUMENTS,
  VOUCHER_STATUSES,
  type AccountLedger,
  type Voucher,
  type VoucherInstrument,
  type VoucherStatus,
  type VoucherType,
} from '@/lib/api/accountsApi';
import {
  buildMoneyVoucherLines,
  registerTotals,
  round2,
  sortRows,
  voucherParties,
} from '@/lib/accountsBooks';
import { count, formatDate, money, startOfMonthIso, todayIso, toNumber } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { voucherLineProblem, voucherPermissionHelp } from '@/lib/vouchers';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  DateRange,
  DeniedCard,
  LoadError,
  PageHeader,
  StatTile,
  StatusPill,
  errorText,
} from './AccountsParts';
import { AutoBadge } from './AutoPostingStatusLine';
import { CsvButton, SectionTitle, VoucherLinesModal } from './ListParts';

type Column = 'voucherDate' | 'voucherNo' | 'party' | 'totalDebit' | 'status' | 'updatedAt';
const DIRECTIONS = {
  voucherDate: 'DESC',
  voucherNo: 'DESC',
  party: 'ASC',
  totalDebit: 'DESC',
  status: 'ASC',
  updatedAt: 'DESC',
} as const;

const MONEY_GROUPS = new Set([CASH_GROUP, BANK_GROUP]);

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...VOUCHER_STATUSES.map((value) => ({ value, label: value })),
];

/** A register row: the voucher with its party and cash / bank account read off its lines. */
type RegisterRow = { voucher: Voucher } & ReturnType<typeof voucherParties>;

interface RegisterCopy {
  title: string;
  subtitle: string;
  noun: string;
  party: string;
  empty: string;
}

const COPY: Partial<Record<VoucherType, RegisterCopy>> = {
  Receipt: {
    title: 'Receipts',
    subtitle: 'Money received into cash or bank, entered as receipt vouchers.',
    noun: 'receipt',
    party: 'Received from',
    empty: 'No receipts in this period.',
  },
  Payment: {
    title: 'Payments',
    subtitle: 'Money paid out of cash or bank, entered as payment vouchers.',
    noun: 'payment',
    party: 'Paid to',
    empty: 'No payments in this period.',
  },
  'Debit Note': {
    title: 'Debit note vouchers',
    subtitle: 'Entries that reduce what is owed to a supplier.',
    noun: 'debit note',
    party: 'Particulars',
    empty: 'No debit note vouchers in this period.',
  },
};

/**
 * One voucher register - Receipts, Payments, or Debit Notes - over a period.
 *
 * It is the same list the Books menu's entry books are built from
 * (`GET accounting/vouchers?voucherType=`), with drafts and cancellations
 * shown rather than hidden: a register is the place to find the entry that
 * never got posted. Writing is the voucher permission, as on Expenses.
 */
export function VoucherRegister({
  voucherType,
  embedded = false,
  children,
}: {
  voucherType: 'Receipt' | 'Payment' | 'Debit Note';
  /** Inside another screen: no page header and no whole-screen denial. */
  embedded?: boolean;
  /** Shown between the KPI tiles and the table. */
  children?: React.ReactNode;
}) {
  const copy = COPY[voucherType] as RegisterCopy;
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  const branchId = activeBranch.branchId ?? undefined;
  const toast = useToast();
  // pharmacy-accounting.controller.ts: GET vouchers is
  // `tenant:pharmacy.accounting:read`; create, post, cancel and verify are
  // `tenant:pharmacy.billing:payment`.
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');
  const canRecord = hasAccess('CAN_RECORD_PAYMENTS');
  const writeHelp = voucherPermissionHelp(currentUser?.role);

  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());
  const [status, setStatus] = useState<'' | VoucherStatus>('');
  const [moneyLedgerId, setMoneyLedgerId] = useState('');
  const [search, setSearch] = useState('');

  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [ledgers, setLedgers] = useState<AccountLedger[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [open, setOpen] = useState<Voucher | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Voucher | null>(null);

  const load = useCallback(async () => {
    if (!canView || !from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const [rows, ledgerRows] = await Promise.all([
        accountsApi.vouchers({
          from,
          to,
          voucherType,
          ...(status ? { status } : {}),
          ...(moneyLedgerId ? { ledgerAccountId: moneyLedgerId } : {}),
          ...(branchId ? { branchId } : {}),
          // The API's ceiling. A register that stopped at the default 500
          // would total short without saying so.
          limit: 2000,
        }),
        accountsApi.ledgers(),
      ]);
      setVouchers(rows);
      setLedgers(ledgerRows);
    } catch (failure) {
      setVouchers([]);
      setError(errorText(failure, `The ${copy.noun} register could not be loaded.`));
    } finally {
      setIsLoading(false);
    }
  }, [canView, from, to, voucherType, status, moneyLedgerId, branchId, copy.noun]);

  useLoadEffect(load, [load]);

  const moneyLedgers = useMemo(() => ledgers.filter((ledger) => MONEY_GROUPS.has(ledger.group)), [ledgers]);

  const term = search.trim().toLowerCase();
  const withParties = useMemo(
    () => vouchers.map((voucher) => ({ voucher, ...voucherParties(voucher) })),
    [vouchers],
  );
  const shown = useMemo(
    () =>
      withParties.filter(
        (row) =>
          !term ||
          [row.voucher.voucherNo, row.voucher.narration, row.voucher.referenceNo, row.party, row.money].some(
            (value) => (value ?? '').toLowerCase().includes(term),
          ),
      ),
    [withParties, term],
  );

  const [sort, setSort] = usePersistentSort<Column>(
    `accounts.vouchers.${voucherType.toLowerCase().replace(/\s+/g, '-')}`,
    { column: 'updatedAt', direction: 'DESC' },
    DIRECTIONS,
  );
  const onSort = (column: Column) => setSort((current) => toggleSort(current, column, DIRECTIONS));
  const sorted = useMemo(
    () =>
      sortRows(
        shown,
        (row) =>
          sort.column === 'party'
            ? row.party
            : sort.column === 'totalDebit'
              ? toNumber(row.voucher.totalDebit)
              : row.voucher[sort.column],
        sort.direction,
      ),
    [shown, sort],
  );
  const paged = usePagedRows(
    sorted,
    `${voucherType}|${from}|${to}|${branchId ?? ''}|${status}|${moneyLedgerId}|${term}|${sort.column}|${sort.direction}`,
  );
  const totals = useMemo(() => registerTotals(shown.map((row) => row.voucher)), [shown]);

  const post = useCallback(
    async (voucher: Voucher) => {
      const done = await toast.run(() => accountsApi.postVoucher(voucher.id), {
        success: (saved) => `${saved?.voucherNo ?? 'Voucher'} posted to the books.`,
        failure: 'Posting was refused.',
        forbidden: writeHelp,
      });
      if (done !== null) void load();
    },
    [toast, writeHelp, load],
  );

  const verify = useCallback(
    async (voucher: Voucher) => {
      const done = await toast.run(() => accountsApi.verifyVoucher(voucher.id), {
        success: `${voucher.voucherNo ?? 'Voucher'} verified.`,
        failure: 'Verification was refused.',
        forbidden: writeHelp,
      });
      if (done !== null) void load();
    },
    [toast, writeHelp, load],
  );

  const moneyLedgerOptions = useMemo(
    () => [
      { value: '', label: 'Any cash / bank account' },
      ...moneyLedgers.map((ledger) => ({ value: ledger.id, label: ledger.name })),
    ],
    [moneyLedgers],
  );

  const columns = useMemo<ColumnDef<RegisterRow>[]>(
    () => [
      {
        id: 'voucherDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: { voucher } } }) => formatDate(voucher.voucherDate),
      },
      {
        id: 'voucherNo',
        header: 'Voucher',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: { voucher } } }) => (
          <>
            <div className="font-bold text-primary-emphasis">
              {voucher.voucherNo ?? 'Draft'}
              {voucher.isAuto && <AutoBadge />}
            </div>
            {voucher.referenceNo && <div className="text-[11px] text-muted-foreground">Ref {voucher.referenceNo}</div>}
          </>
        ),
      },
      {
        id: 'party',
        header: copy.party,
        enableSorting: true,
        meta: { className: 'text-xs' },
        cell: ({ row: { original: { voucher, party } } }) => (
          <div className="max-w-64">
            <div className="truncate" title={party}>
              {party}
            </div>
            {voucher.narration && (
              <div className="text-[11px] text-muted-foreground truncate" title={voucher.narration}>
                {voucher.narration}
              </div>
            )}
          </div>
        ),
      },
      ...(voucherType !== 'Debit Note'
        ? [
            {
              id: 'money',
              header: 'Cash / bank',
              meta: { className: 'text-xs text-muted-foreground' },
              cell: ({ row: { original } }) => original.money,
            } satisfies ColumnDef<RegisterRow>,
          ]
        : []),
      {
        id: 'instrument',
        header: 'Instrument',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: { voucher } } }) => voucher.instrument ?? '—',
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: { voucher } } }) => (
          <StatusPill status={voucher.status === 'Posted' && voucher.verifiedAt ? 'Verified' : voucher.status} />
        ),
      },
      {
        id: 'totalDebit',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: { voucher } } }) => money(voucher.totalDebit),
      },
      dateModifiedColumn<RegisterRow>((row) => row.voucher.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: { voucher } } }) => (
          <RowActions
            label={`Actions for ${voucher.voucherNo ?? 'draft voucher'}`}
            actions={[
              { label: 'Show lines', icon: ListTree, onSelect: () => setOpen(voucher) },
              {
                label: 'Post',
                icon: Send,
                separatorBefore: true,
                onSelect: () => void post(voucher),
                hidden: !canRecord || voucher.status !== 'Draft' || voucher.isAuto,
              },
              {
                label: 'Verify',
                icon: BadgeCheck,
                title: 'Someone other than the person who entered it',
                onSelect: () => void verify(voucher),
                hidden: !canRecord || voucher.status !== 'Posted' || Boolean(voucher.verifiedAt),
              },
              // An auto voucher is corrected on its document: the API refuses a cancel.
              {
                label: 'Cancel',
                icon: XCircle,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => setCancelling(voucher),
                hidden: !canRecord || voucher.status === 'Cancelled' || voucher.isAuto,
              },
            ]}
          />
        ),
      },
    ],
    [canRecord, copy.party, post, verify, voucherType],
  );

  const defaultFrom = startOfMonthIso();
  const isFiltered =
    term !== '' || status !== '' || moneyLedgerId !== '' || from !== defaultFrom || to !== todayIso();
  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setMoneyLedgerId('');
    setFrom(defaultFrom);
    setTo(todayIso());
  };

  if (!canView) {
    return embedded ? (
      <PermissionNote>
        {permissionHelp(`read ${copy.noun} vouchers`, currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      </PermissionNote>
    ) : (
      <DeniedCard title={`${copy.title} are not part of your role`} />
    );
  }

  const canCreate = voucherType !== 'Debit Note';

  return (
    <div className="text-foreground font-sans space-y-5">
      {!embedded && (
        <PageHeader
          icon={voucherType === 'Receipt' ? ArrowDownLeft : ArrowUpRight}
          tone={voucherType === 'Receipt' ? 'success' : 'warning'}
          title={copy.title}
          subtitle={copy.subtitle}
          actions={
            canCreate && (
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                disabled={!canRecord}
                title={canRecord ? undefined : writeHelp}
                className={voucherType === 'Receipt' ? buttonClass.primary : buttonClass.primary}
              >
                {canRecord ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />} New {copy.noun}
              </button>
            )
          }
        />
      )}

      {!canRecord && <PermissionNote>{writeHelp}</PermissionNote>}

      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <StatTile
          label={`${copy.title} (not cancelled)`}
          value={money(totals.amount)}
          tone={voucherType === 'Receipt' ? 'text-success-emphasis' : 'text-warning-emphasis'}
          hint={`${count(totals.count - totals.cancelled)} vouchers`}
        />
        <StatTile label="Posted" value={money(totals.postedAmount)} hint={`${count(totals.posted)} in the books`} />
        <StatTile
          label="Drafts"
          value={count(totals.draft)}
          tone={totals.draft ? 'text-warning-emphasis' : 'text-foreground'}
          hint="Saved, not yet in the books"
        />
        <StatTile
          label="Awaiting verification"
          value={count(totals.unverified)}
          hint={totals.cancelled ? `${count(totals.cancelled)} cancelled` : 'Posted, not yet checked'}
        />
      </div>

      {children}

      <section className="space-y-3">
        <SectionTitle title={`${copy.title} register`} hint="Show a row's ledger lines from its actions." />
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Number, party, narration…"
          filters={
            <>
              <div className="flex items-center gap-2 text-xs">
                <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
              </div>
              <DataTableFilter
                label="Status"
                value={status}
                onChange={(value) => setStatus(value as '' | VoucherStatus)}
                options={STATUS_OPTIONS}
                className="w-full sm:w-32"
              />
              {voucherType !== 'Debit Note' && (
                <DataTableFilter
                  label="Cash or bank account"
                  value={moneyLedgerId}
                  onChange={setMoneyLedgerId}
                  options={moneyLedgerOptions}
                  className="w-full sm:w-48"
                />
              )}
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <CsvButton
              name={`${copy.noun.replace(/\s+/g, '-')}s-${from}-${to}.csv`}
              rows={sorted.map((row) => ({
                date: row.voucher.voucherDate,
                voucher: row.voucher.voucherNo ?? 'Draft',
                status: row.voucher.status,
                party: row.party,
                account: row.money,
                instrument: row.voucher.instrument ?? '',
                reference: row.voucher.referenceNo ?? '',
                narration: row.voucher.narration ?? '',
                amount: row.voucher.totalDebit,
              }))}
            />
          }
        />
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.voucher.id}
          rowClassName={() => 'text-foreground'}
          loading={isLoading}
          loadingText={`Loading ${copy.noun}s…`}
          noun={`${copy.noun}s`}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as Column)}
          emptyState={term ? 'Nothing matches the search.' : copy.empty}
          footerContent={
            shown.length > 0 ? (
              <div className="flex justify-end text-xs tabular-nums text-muted-foreground">
                <span>
                  {count(shown.length)} {copy.noun}s &bull;{' '}
                  <span className="text-foreground font-bold">{money(totals.amount)}</span>
                </span>
              </div>
            ) : undefined
          }
        />
      </section>

      {open && <VoucherLinesModal voucher={open} lineNarration onClose={() => setOpen(null)} />}

      {isCreateOpen && (voucherType === 'Receipt' || voucherType === 'Payment') && (
        <MoneyVoucherModal
          voucherType={voucherType}
          ledgers={ledgers}
          writeHelp={writeHelp}
          onClose={() => setIsCreateOpen(false)}
          onSaved={() => {
            setIsCreateOpen(false);
            void load();
          }}
        />
      )}

      {cancelling && (
        <CancelModal
          voucher={cancelling}
          writeHelp={writeHelp}
          onClose={() => setCancelling(null)}
          onDone={() => {
            setCancelling(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

interface DraftLine {
  key: string;
  ledgerAccountId: string;
  amount: number;
  narration: string;
}

/**
 * A receipt or a payment the way the counter thinks of one: which cash or
 * bank account, and who it was from or to. The double entry is built from
 * that (`buildMoneyVoucherLines`), so the operator cannot enter one that
 * does not balance or that the API would refuse for its type.
 */
function MoneyVoucherModal({
  voucherType,
  ledgers,
  writeHelp,
  onClose,
  onSaved,
}: {
  voucherType: 'Receipt' | 'Payment';
  ledgers: AccountLedger[];
  writeHelp: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const { activeBranch } = useRBAC();
  const moneyLedgers = ledgers.filter((ledger) => MONEY_GROUPS.has(ledger.group));
  const partyLedgers = ledgers.filter((ledger) => !MONEY_GROUPS.has(ledger.group));

  const [moneyLedgerId, setMoneyLedgerId] = useState(moneyLedgers[0]?.id ?? '');
  const [voucherDate, setVoucherDate] = useState(todayIso());
  const [instrument, setInstrument] = useState<VoucherInstrument>('Cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [referenceDate, setReferenceDate] = useState('');
  const [narration, setNarration] = useState('');
  const [postNow, setPostNow] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([{ key: 'l1', ledgerAccountId: '', amount: 0, narration: '' }]);

  const built = buildMoneyVoucherLines(voucherType, moneyLedgerId, lines);
  const problem = built.problem ?? voucherLineProblem(built.lines);

  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (problem) {
      toast.error(problem);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        accountsApi.createVoucher({
          voucherType,
          voucherDate,
          lines: built.lines,
          instrument,
          post: postNow,
          ...(narration.trim() ? { narration: narration.trim() } : {}),
          ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
          ...(referenceDate ? { referenceDate } : {}),
          ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
        }),
      {
        success: (voucher) =>
          postNow
            ? `${voucher?.voucherNo ?? voucherType} posted: ${money(built.total)}.`
            : `${voucherType} saved as a draft.`,
        failure: `Could not save the ${voucherType.toLowerCase()}.`,
        forbidden: writeHelp,
      },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  const isReceipt = voucherType === 'Receipt';

  return (
    <Modal
      title={`New ${voucherType.toLowerCase()}`}
      description={
        isReceipt
          ? 'Money received: debited to the cash or bank account, credited to whoever paid it.'
          : 'Money paid: debited to whoever received it, credited to the cash or bank account.'
      }
      icon={isReceipt ? ArrowDownLeft : ArrowUpRight}
      tone={isReceipt ? 'success' : 'warning'}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="money-voucher-form" disabled={isSaving || Boolean(problem)} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : postNow ? `Post ${money(built.total)}` : 'Save draft'}
          </button>
        </>
      }
    >
      <form id="money-voucher-form" onSubmit={submit} className="space-y-5">
        {moneyLedgers.length === 0 && (
          <Notice tone="warning">
            There is no Cash-in-Hand or Bank Accounts ledger to {isReceipt ? 'receive into' : 'pay from'}.
          </Notice>
        )}
        <FormGrid columns={4}>
          <Field label={isReceipt ? 'Received into' : 'Paid from'} required span={2}>
            <SelectBox value={moneyLedgerId} onChange={setMoneyLedgerId}>
              <option value="">Select cash or bank…</option>
              {moneyLedgers.map((ledger) => (
                <option key={ledger.id} value={ledger.id}>
                  {ledger.name} ({ledger.group})
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Date" required>
            <input
              type="date"
              value={voucherDate}
              onChange={(event) => setVoucherDate(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Instrument">
            <SelectBox value={instrument} onChange={(value) => setInstrument(value as VoucherInstrument)}>
              {VOUCHER_INSTRUMENTS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Cheque / UTR / reference" span={2} hint="Used to pair the entry with the bank statement.">
            <input
              value={referenceNo}
              onChange={(event) => setReferenceNo(event.target.value)}
              maxLength={60}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Reference date">
            <input
              type="date"
              value={referenceDate}
              onChange={(event) => setReferenceDate(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Narration" span={4}>
            <input
              value={narration}
              onChange={(event) => setNarration(event.target.value)}
              maxLength={1000}
              placeholder={isReceipt ? 'e.g. Balance received against bill PH/0042' : 'e.g. Part payment, Cipla bill 7781'}
              className={inputClass}
            />
          </Field>
        </FormGrid>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-foreground">{isReceipt ? 'Received from' : 'Paid to'}</span>
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [...prev, { key: `l${Date.now()}`, ledgerAccountId: '', amount: 0, narration: '' }])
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
                    {partyLedgers.map((ledger) => (
                      <option key={ledger.id} value={ledger.id}>
                        {ledger.name} ({ledger.group})
                      </option>
                    ))}
                  </SelectBox>
                </div>
                <div className="w-40 shrink-0">
                  <input
                    value={line.narration}
                    onChange={(event) => update(line.key, { narration: event.target.value })}
                    placeholder="Against bill…"
                    aria-label="Line narration"
                    maxLength={500}
                    className={compactInputClass}
                  />
                </div>
                <div className="w-32 shrink-0">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={line.amount || ''}
                    onChange={(event) => update(line.key, { amount: round2(Number(event.target.value) || 0) })}
                    placeholder="Amount"
                    aria-label="Amount"
                    className={`${compactInputClass} text-right tabular-nums`}
                  />
                </div>
                {lines.length > 1 && (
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
              problem ? 'text-danger-emphasis' : 'text-success-emphasis'
            }`}
          >
            <span>Total {money(built.total)}</span>
            <span>{problem ?? 'Balanced'}</span>
          </div>
        </div>

        <Toggle label="Post to the books straight away" on={postNow} onChange={setPostNow} />
      </form>
    </Modal>
  );
}

function CancelModal({
  voucher,
  writeHelp,
  onClose,
  onDone,
}: {
  voucher: Voucher;
  writeHelp: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) return;
    setIsSaving(true);
    const done = await toast.run(() => accountsApi.cancelVoucher(voucher.id, reason.trim()), {
      success: `${voucher.voucherNo ?? 'Draft'} cancelled. It stays in the register, out of every balance.`,
      failure: 'Cancellation was refused.',
      forbidden: writeHelp,
    });
    setIsSaving(false);
    if (done !== null) onDone();
  };

  return (
    <Modal
      title={`Cancel ${voucher.voucherNo ?? 'this draft'}`}
      description={`${voucher.voucherType} of ${money(voucher.totalDebit)} dated ${formatDate(voucher.voucherDate)}. The number and lines are kept on the record.`}
      icon={XCircle}
      tone="danger"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Keep it
          </button>
          <button type="submit" form="cancel-voucher-form" disabled={!reason.trim() || isSaving} className={buttonClass.danger}>
            {isSaving ? 'Cancelling…' : 'Cancel voucher'}
          </button>
        </>
      }
    >
      <form id="cancel-voucher-form" onSubmit={submit}>
        <Field label="Reason" required hint="Required by the books: an unexplained reversal is worse evidence than none.">
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder="e.g. Duplicate of RCP/2026-27/00042"
            className={textareaClass}
          />
        </Field>
      </form>
    </Modal>
  );
}
