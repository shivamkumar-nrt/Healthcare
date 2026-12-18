'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Ban, Check, Link2, Sparkles, Unlink, Upload } from 'lucide-react';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  buttonClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { useToast } from '@/lib/toast';
import {
  accountsApi,
  type AccountLedger,
  type BankMatchStatus,
  type BankReconciliation as Reconciliation,
  type BankStatementLine,
  type ReconcilableBookLine,
} from '@/lib/api/accountsApi';
import {
  matchCandidates,
  parseBankStatementCsv,
  sortRows,
  statementAmount,
  type ParsedStatement,
} from '@/lib/accountsBooks';
import { count, formatDate, money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import {
  DateRange,
  LoadError,
  StatTile,
  StatusPill,
  errorText,
  theadRowClass,
} from './AccountsParts';
import { SectionTitle } from './ListParts';

type LineColumn = 'statementDate' | 'description' | 'amount' | 'matchStatus' | 'updatedAt';
const LINE_DIRECTIONS = {
  statementDate: 'ASC',
  description: 'ASC',
  amount: 'DESC',
  matchStatus: 'ASC',
  updatedAt: 'DESC',
} as const;

const STATUS_FILTERS: ReadonlyArray<{ value: '' | BankMatchStatus; label: string }> = [
  { value: '', label: 'All lines' },
  { value: 'Unmatched', label: 'Unmatched' },
  { value: 'Matched', label: 'Matched' },
  { value: 'Ignored', label: 'Ignored' },
];

const DEFAULT_STATUS: '' | BankMatchStatus = 'Unmatched';

const UNCLEARED_COLUMNS: ColumnDef<ReconcilableBookLine>[] = [
  {
    id: 'voucherDate',
    header: 'Date',
    meta: { className: 'text-xs tabular-nums' },
    cell: ({ row: { original: line } }) => formatDate(line.voucherDate),
  },
  {
    id: 'voucherNo',
    header: 'Voucher',
    meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
    cell: ({ row: { original: line } }) => line.voucherNo ?? '—',
  },
  {
    id: 'narration',
    header: 'Narration',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: line } }) => <div className="max-w-64 truncate">{line.narration ?? '—'}</div>,
  },
  {
    id: 'instrumentNo',
    header: 'Instrument',
    meta: { className: 'text-xs text-muted-foreground' },
    cell: ({ row: { original: line } }) => line.instrumentNo ?? '—',
  },
  {
    id: 'debit',
    header: 'Deposit (Dr)',
    meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
    cell: ({ row: { original: line } }) => (line.debit ? money(line.debit) : ''),
  },
  {
    id: 'credit',
    header: 'Payment (Cr)',
    meta: { align: 'right', className: 'text-xs tabular-nums text-warning-emphasis' },
    cell: ({ row: { original: line } }) => (line.credit ? money(line.credit) : ''),
  },
];

/**
 * Bank reconciliation: an imported statement against the bank ledger.
 *
 * The API suggests pairings and never applies them; a suggestion here is one
 * click to accept, and anything else is matched by hand from the entries of
 * exactly the same amount - the only ones the API will accept.
 */
export function BankReconciliation({
  bankLedgers,
  from,
  to,
  onFrom,
  onTo,
  canWrite,
  writeHelp,
}: {
  bankLedgers: AccountLedger[];
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
  canWrite: boolean;
  writeHelp: string;
}) {
  const toast = useToast();
  const [ledgerId, setLedgerId] = useState('');
  const activeLedgerId = ledgerId || bankLedgers[0]?.id || '';

  const [data, setData] = useState<Reconciliation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'' | BankMatchStatus>(DEFAULT_STATUS);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [matching, setMatching] = useState<BankStatementLine | null>(null);
  const [ignoring, setIgnoring] = useState<BankStatementLine | null>(null);

  const load = useCallback(async () => {
    if (!activeLedgerId || !from || !to) {
      setData(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setData(await accountsApi.bankReconciliation({ ledgerAccountId: activeLedgerId, from, to }));
    } catch (failure) {
      setData(null);
      setError(errorText(failure, 'The reconciliation could not be built.'));
    } finally {
      setIsLoading(false);
    }
  }, [activeLedgerId, from, to]);

  useLoadEffect(load, [load]);

  const suggestionFor = useMemo(() => {
    const map = new Map<string, { line: ReconcilableBookLine; reason: string; confidence: string }>();
    const bookById = new Map((data?.bookLines ?? []).map((line) => [line.voucherLineId, line]));
    for (const suggestion of data?.suggestions ?? []) {
      const line = bookById.get(suggestion.voucherLineId);
      if (line) map.set(suggestion.statementLineId, { line, reason: suggestion.reason, confidence: suggestion.confidence });
    }
    return map;
  }, [data]);

  const bookById = useMemo(
    () => new Map((data?.bookLines ?? []).map((line) => [line.voucherLineId, line])),
    [data],
  );

  const [sort, setSort] = usePersistentSort<LineColumn>(
    'accounts.bankBook.reconciliation.lines',
    { column: 'updatedAt', direction: 'DESC' },
    LINE_DIRECTIONS,
  );
  const onSort = (column: LineColumn) => setSort((current) => toggleSort(current, column, LINE_DIRECTIONS));
  const lines = useMemo(() => {
    const filtered = (data?.statementLines ?? []).filter(
      (line) => !statusFilter || line.matchStatus === statusFilter,
    );
    return sortRows(
      filtered,
      (line) => (sort.column === 'amount' ? Math.abs(statementAmount(line)) : line[sort.column]),
      sort.direction,
    );
  }, [data, statusFilter, sort]);
  const linesPage = usePagedRows(lines, `${activeLedgerId}|${from}|${to}|${statusFilter}|${sort.column}|${sort.direction}`);

  const uncleared = useMemo(
    () => (data?.bookLines ?? []).filter((line) => !line.clearedDate),
    [data],
  );
  const unclearedPage = usePagedRows(uncleared, `${activeLedgerId}|${from}|${to}`, 10);

  const match = useCallback(
    async (line: BankStatementLine, book: ReconcilableBookLine, clearedDate?: string) => {
      const done = await toast.run(
        () =>
          accountsApi.matchBankLine({
            statementLineId: line.id,
            voucherLineId: book.voucherLineId,
            ...(clearedDate ? { clearedDate } : {}),
          }),
        {
          success: `Matched to ${book.voucherNo ?? 'the entry'}.`,
          failure: 'The match was refused.',
          forbidden: writeHelp,
        },
      );
      if (done !== null) {
        setMatching(null);
        void load();
      }
    },
    [toast, writeHelp, load],
  );

  const unmatch = useCallback(
    async (line: BankStatementLine) => {
      const done = await toast.run(() => accountsApi.unmatchBankLine(line.id), {
        success: line.matchStatus === 'Ignored' ? 'Line restored to the working list.' : 'Match undone.',
        failure: 'Could not undo the match.',
        forbidden: writeHelp,
      });
      if (done !== null) void load();
    },
    [toast, writeHelp, load],
  );

  const ledgerOptions = useMemo(
    () =>
      bankLedgers.map((ledger) => ({
        value: ledger.id,
        label: `${ledger.name}${ledger.bankAccountNumber ? ` (…${ledger.bankAccountNumber.slice(-4)})` : ''}`,
      })),
    [bankLedgers],
  );

  const columns = useMemo<ColumnDef<BankStatementLine>[]>(
    () => [
      {
        id: 'statementDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums align-top' },
        cell: ({ row: { original: line } }) => formatDate(line.statementDate),
      },
      {
        id: 'description',
        header: 'Description',
        enableSorting: true,
        meta: { className: 'text-xs align-top' },
        cell: ({ row: { original: line } }) => (
          <div className="max-w-64">
            <div className="truncate" title={line.description}>
              {line.description}
            </div>
            {line.referenceNo && <div className="text-[11px] text-muted-foreground">Ref {line.referenceNo}</div>}
            {line.ignoreReason && (
              <div className="text-[11px] text-muted-foreground italic truncate" title={line.ignoreReason}>
                {line.ignoreReason}
              </div>
            )}
          </div>
        ),
      },
      {
        id: 'withdrawal',
        header: 'Withdrawal',
        meta: { align: 'right', className: 'text-xs tabular-nums text-warning-emphasis align-top' },
        cell: ({ row: { original: line } }) => (line.withdrawal ? money(line.withdrawal) : ''),
      },
      {
        id: 'deposit',
        header: 'Deposit',
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis align-top' },
        cell: ({ row: { original: line } }) => (line.deposit ? money(line.deposit) : ''),
      },
      {
        id: 'runningBalance',
        header: 'Bank balance',
        meta: { align: 'right', className: 'text-xs tabular-nums text-muted-foreground align-top' },
        cell: ({ row: { original: line } }) => (line.runningBalance === null ? '—' : money(line.runningBalance)),
      },
      {
        id: 'matchStatus',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'text-xs align-top' },
        cell: ({ row: { original: line } }) => <StatusPill status={line.matchStatus} />,
      },
      {
        id: 'entry',
        header: 'Entry in the books',
        meta: { className: 'text-xs align-top' },
        cell: ({ row: { original: line } }) => {
          const suggestion = suggestionFor.get(line.id);
          const matched = line.matchedVoucherLineId ? bookById.get(line.matchedVoucherLineId) : null;
          return matched ? (
            <span>
              <span className="font-bold text-primary-emphasis">{matched.voucherNo ?? '—'}</span>{' '}
              <span className="text-muted-foreground">{formatDate(matched.voucherDate)}</span>
            </span>
          ) : suggestion ? (
            <span className="inline-flex items-start gap-1 text-primary-emphasis">
              <Sparkles className="w-3 h-3 mt-0.5 shrink-0" />
              <span>
                {suggestion.line.voucherNo ?? '—'}{' '}
                <span className="text-[11px] text-muted-foreground">({suggestion.reason})</span>
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        },
      },
      dateModifiedColumn<BankStatementLine>((line) => line.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: line } }) => {
          if (!canWrite) return <span className="text-[11px] text-muted-foreground">—</span>;
          const suggestion = suggestionFor.get(line.id);
          const isUnmatched = line.matchStatus === 'Unmatched';
          return (
            <RowActions
              label={`Actions for the ${formatDate(line.statementDate)} line`}
              actions={[
                {
                  label: 'Accept suggestion',
                  icon: Check,
                  title: suggestion ? `Match to ${suggestion.line.voucherNo ?? 'the suggested entry'}` : undefined,
                  onSelect: () => {
                    if (suggestion) void match(line, suggestion.line);
                  },
                  hidden: !isUnmatched || !suggestion,
                },
                { label: 'Match', icon: Link2, onSelect: () => setMatching(line), hidden: !isUnmatched },
                {
                  label: 'Ignore',
                  icon: Ban,
                  separatorBefore: true,
                  onSelect: () => setIgnoring(line),
                  hidden: !isUnmatched,
                },
                {
                  label: line.matchStatus === 'Ignored' ? 'Restore' : 'Unmatch',
                  icon: Unlink,
                  onSelect: () => void unmatch(line),
                  hidden: isUnmatched,
                },
              ]}
            />
          );
        },
      },
    ],
    [bookById, canWrite, match, suggestionFor, unmatch],
  );

  const isFiltered = statusFilter !== DEFAULT_STATUS || ledgerId !== '';
  const resetFilters = () => {
    setStatusFilter(DEFAULT_STATUS);
    setLedgerId('');
  };

  const summary = data?.summary;
  const differenceTone =
    summary?.difference === null || summary?.difference === undefined
      ? 'text-muted-foreground'
      : Math.abs(summary.difference) < 0.005
        ? 'text-success-emphasis'
        : 'text-danger-emphasis';

  if (bankLedgers.length === 0) {
    return (
      <Notice tone="info">
        There is no ledger in the Bank Accounts group yet. Create one in the chart of accounts, then
        import its statement here.
      </Notice>
    );
  }

  return (
    <div className="space-y-5">
      {!canWrite && <PermissionNote>{writeHelp}</PermissionNote>}
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <StatTile label="Balance as per books" value={summary ? money(summary.balanceAsPerBooks) : '—'} />
        <StatTile
          label="Uncleared payments"
          value={summary ? money(summary.unclearedPayments) : '—'}
          tone="text-warning-emphasis"
        />
        <StatTile
          label="Uncleared receipts"
          value={summary ? money(summary.unclearedReceipts) : '—'}
          tone="text-success-emphasis"
        />
        <StatTile label="Reconciled balance" value={summary ? money(summary.reconciledBalance) : '—'} tone="text-primary-emphasis" />
        <StatTile
          label="Balance as per bank"
          value={summary?.balanceAsPerBank === null || !summary ? '—' : money(summary.balanceAsPerBank)}
          hint={summary && summary.balanceAsPerBank === null ? 'No running balance imported' : undefined}
        />
        <StatTile
          label="Difference"
          value={summary?.difference === null || !summary ? 'Not run' : money(summary.difference)}
          tone={differenceTone}
          hint={
            summary
              ? `${count(summary.unmatchedStatementLines)} statement / ${count(summary.unmatchedVoucherLines)} book lines unmatched`
              : undefined
          }
        />
      </div>

      <section className="space-y-3">
        <SectionTitle
          title="Statement lines"
          hint="Suggestions are only offered where exactly one entry fits. Two candidates of the same amount and date are for you to decide."
        />
        <DataTableToolbar
          filters={
            <>
              <DataTableFilter
                label="Bank account"
                value={activeLedgerId}
                onChange={setLedgerId}
                options={ledgerOptions}
                className="w-full sm:w-56"
              />
              <div className="flex items-center gap-2 text-xs">
                <DateRange from={from} to={to} onFrom={onFrom} onTo={onTo} />
              </div>
              <DataTableFilter
                label="Status"
                value={statusFilter}
                onChange={(value) => setStatusFilter(value as '' | BankMatchStatus)}
                options={STATUS_FILTERS}
                className="w-full sm:w-36"
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            canWrite ? (
              <button type="button" onClick={() => setIsImportOpen(true)} className={smallButtonClass.primary}>
                <Upload className="h-3.5 w-3.5" /> Import statement
              </button>
            ) : undefined
          }
        />
        <DataTable
          columns={columns}
          data={linesPage.pageRows}
          getRowId={(line) => line.id}
          rowClassName={() => 'text-foreground'}
          loading={isLoading}
          loadingText="Building the reconciliation…"
          noun="statement lines"
          total={linesPage.total}
          page={linesPage.page}
          pageSize={linesPage.pageSize}
          onPageChange={linesPage.setPage}
          onPageSizeChange={linesPage.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as LineColumn)}
          emptyState={
            (data?.statementLines.length ?? 0) === 0
              ? 'No statement imported for this period. Import the bank’s CSV to start.'
              : 'No lines with this status.'
          }
        />
      </section>

      <section className="space-y-3">
        <SectionTitle
          title="Entries in the books not yet cleared by the bank"
          hint="Cheques issued and deposits made that the statement does not show yet. These are the reconciling items."
        />
        <DataTableToolbar onRefresh={() => void load()} isRefreshing={isLoading} />
        <DataTable
          columns={UNCLEARED_COLUMNS}
          data={unclearedPage.pageRows}
          getRowId={(line) => line.voucherLineId}
          rowClassName={() => 'text-foreground'}
          loading={isLoading}
          noun="entries"
          stickyLastColumn={false}
          total={unclearedPage.total}
          page={unclearedPage.page}
          pageSize={unclearedPage.pageSize}
          onPageChange={unclearedPage.setPage}
          onPageSizeChange={unclearedPage.setPageSize}
          emptyState="Every entry in this period has cleared the bank."
        />
      </section>

      {isImportOpen && (
        <ImportModal
          ledger={bankLedgers.find((ledger) => ledger.id === activeLedgerId) ?? null}
          writeHelp={writeHelp}
          onClose={() => setIsImportOpen(false)}
          onImported={() => {
            setIsImportOpen(false);
            void load();
          }}
        />
      )}

      {matching && (
        <MatchModal
          line={matching}
          candidates={matchCandidates(matching, data?.bookLines ?? [])}
          onClose={() => setMatching(null)}
          onMatch={(book, clearedDate) => match(matching, book, clearedDate)}
        />
      )}

      {ignoring && (
        <IgnoreModal
          line={ignoring}
          writeHelp={writeHelp}
          onClose={() => setIgnoring(null)}
          onDone={() => {
            setIgnoring(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function ImportModal({
  ledger,
  writeHelp,
  onClose,
  onImported,
}: {
  ledger: AccountLedger | null;
  writeHelp: string;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setParsed(parseBankStatementCsv(await file.text()));
  };

  const submit = async () => {
    if (!ledger || !parsed?.rows.length) return;
    setIsSaving(true);
    const result = await toast.run(
      () => accountsApi.importBankStatement({ ledgerAccountId: ledger.id, rows: parsed.rows }),
      {
        success: (done) =>
          `${count(done.imported)} lines imported` +
          (done.skippedAsDuplicate ? `, ${count(done.skippedAsDuplicate)} already there and skipped.` : '.'),
        failure: 'The statement was not imported.',
        forbidden: writeHelp,
      },
    );
    setIsSaving(false);
    if (result) onImported();
  };

  const rows = parsed?.rows ?? [];
  const withdrawals = rows.reduce((sum, row) => sum + (row.withdrawal ?? 0), 0);
  const deposits = rows.reduce((sum, row) => sum + (row.deposit ?? 0), 0);

  return (
    <Modal
      title="Import a bank statement"
      description={ledger ? `Into ${ledger.name}. Re-importing an overlapping period adds only the new lines.` : undefined}
      icon={Upload}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={isSaving || rows.length === 0 || !ledger}
            className={buttonClass.primary}
          >
            {isSaving ? 'Importing…' : `Import ${count(rows.length)} lines`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <Field
          label="Statement file (CSV)"
          hint="Export the statement from net banking as CSV. The header row needs Date, Description, and Withdrawal / Deposit columns; a Balance column lets the reconciliation check the bank’s own figure."
        >
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => void readFile(event.target.files?.[0])}
            className={`${inputClass} py-1.5`}
          />
        </Field>

        {parsed && (
          <>
            <FormGrid columns={3}>
              <StatTile label="Lines read" value={count(rows.length)} />
              <StatTile label="Withdrawals" value={money(withdrawals)} tone="text-warning-emphasis" />
              <StatTile label="Deposits" value={money(deposits)} tone="text-success-emphasis" />
            </FormGrid>

            {parsed.errors.length > 0 && (
              <Notice tone="warning">
                <p className="font-semibold [overflow-wrap:anywhere]">
                  {count(parsed.errors.length)} line{parsed.errors.length === 1 ? '' : 's'} in {fileName} could not be read
                  and will not be imported:
                </p>
                <ul className="mt-1 list-disc pl-4 max-h-28 overflow-y-auto">
                  {parsed.errors.slice(0, 20).map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                  {parsed.errors.length > 20 && <li>…and {count(parsed.errors.length - 20)} more.</li>}
                </ul>
              </Notice>
            )}

            {rows.length > 0 && (
              <div className="max-h-64 overflow-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className={theadRowClass}>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3 text-right">Withdrawal</th>
                      <th className="py-2 px-3 text-right">Deposit</th>
                      <th className="py-2 px-3 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {rows.slice(0, 50).map((row, index) => (
                      <tr key={`${row.statementDate}-${index}`}>
                        <td className="py-1.5 px-3 whitespace-nowrap">{formatDate(row.statementDate)}</td>
                        <td className="py-1.5 px-3 max-w-64 truncate">{row.description}</td>
                        <td className="py-1.5 px-3 text-right">{row.withdrawal ? money(row.withdrawal) : ''}</td>
                        <td className="py-1.5 px-3 text-right">{row.deposit ? money(row.deposit) : ''}</td>
                        <td className="py-1.5 px-3 text-right text-muted-foreground">
                          {row.runningBalance === undefined ? '—' : money(row.runningBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 50 && (
                  <p className="px-3 py-2 text-[11px] text-muted-foreground">
                    Showing the first 50 of {count(rows.length)}. All of them will be imported.
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function MatchModal({
  line,
  candidates,
  onClose,
  onMatch,
}: {
  line: BankStatementLine;
  candidates: ReconcilableBookLine[];
  onClose: () => void;
  onMatch: (book: ReconcilableBookLine, clearedDate?: string) => Promise<void>;
}) {
  const [chosen, setChosen] = useState(candidates[0]?.voucherLineId ?? '');
  const [clearedDate, setClearedDate] = useState(line.statementDate);
  const [isSaving, setIsSaving] = useState(false);
  const amount = statementAmount(line);
  const book = candidates.find((candidate) => candidate.voucherLineId === chosen) ?? null;

  const submit = async () => {
    if (!book) return;
    setIsSaving(true);
    await onMatch(book, clearedDate && clearedDate !== line.statementDate ? clearedDate : undefined);
    setIsSaving(false);
  };

  return (
    <Modal
      title="Match a statement line"
      description={`${formatDate(line.statementDate)} · ${line.description} · ${money(Math.abs(amount))} ${
        amount > 0 ? 'withdrawn' : 'deposited'
      }`}
      icon={Link2}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void submit()} disabled={!book || isSaving} className={buttonClass.primary}>
            {isSaving ? 'Matching…' : 'Match'}
          </button>
        </>
      }
    >
      {candidates.length === 0 ? (
        <Notice tone="warning">
          No unmatched entry in this period is for exactly {money(Math.abs(amount))} on the{' '}
          {amount > 0 ? 'payment' : 'receipt'} side. The amounts must agree to the paisa: post the
          missing entry (or the bank charge that makes up the difference) first, or widen the period.
        </Notice>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2" role="radiogroup" aria-label="Entry to match">
            {candidates.map((candidate) => (
              <label
                key={candidate.voucherLineId}
                className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-xs cursor-pointer ${
                  chosen === candidate.voucherLineId ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'
                }`}
              >
                <input
                  type="radio"
                  name="candidate"
                  checked={chosen === candidate.voucherLineId}
                  onChange={() => setChosen(candidate.voucherLineId)}
                />
                <span className="font-bold text-primary-emphasis w-32">{candidate.voucherNo ?? '—'}</span>
                <span className="w-24 tabular-nums">{formatDate(candidate.voucherDate)}</span>
                <span className="flex-1 truncate text-muted-foreground">
                  {candidate.narration ?? '—'}
                  {candidate.instrumentNo ? ` · ${candidate.instrumentNo}` : ''}
                </span>
                <span className="tabular-nums font-bold">{money(candidate.credit || candidate.debit)}</span>
              </label>
            ))}
          </div>
          <FormGrid columns={2}>
            <Field label="Cleared on" hint="The day the bank moved the money - by default the statement date.">
              <input
                type="date"
                value={clearedDate}
                onChange={(event) => setClearedDate(event.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </Field>
          </FormGrid>
        </div>
      )}
    </Modal>
  );
}

function IgnoreModal({
  line,
  writeHelp,
  onClose,
  onDone,
}: {
  line: BankStatementLine;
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
    const done = await toast.run(() => accountsApi.ignoreBankLine(line.id, reason.trim()), {
      success: 'Line set aside.',
      failure: 'Could not set the line aside.',
      forbidden: writeHelp,
    });
    setIsSaving(false);
    if (done !== null) onDone();
  };

  return (
    <Modal
      title="Set a statement line aside"
      description={`${formatDate(line.statementDate)} · ${line.description}`}
      icon={Ban}
      tone="warning"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="ignore-line-form" disabled={!reason.trim() || isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : 'Set aside'}
          </button>
        </>
      }
    >
      <form id="ignore-line-form" onSubmit={submit}>
        <Field
          label="Why"
          required
          hint="For a line that will never have an entry of its own - a charge already booked by journal, a sweep between the clinic’s own accounts."
        >
          <textarea
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={500}
            placeholder="e.g. Bank charge already booked by journal JRN/2026-27/00012"
            className={textareaClass}
          />
        </Field>
      </form>
    </Modal>
  );
}
