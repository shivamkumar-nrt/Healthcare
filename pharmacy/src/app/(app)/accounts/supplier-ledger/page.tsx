'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { FileText, Info, ListTree, Truck } from 'lucide-react';
import { Modal, Notice, SelectBox, compactInputClass } from '@/components/ui/form';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, formatDate, money, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import {
  accountsApi,
  type DueSchedule,
  type DueScheduleSupplier,
  type PayablesAgeing,
  type SupplierAgeing,
  type SupplierOption,
  type SupplierStatement,
  type SupplierStatementRow,
} from '@/lib/api/accountsApi';
import { sortRows } from '@/lib/accountsBooks';
import {
  ageingFor,
  dueScheduleFor,
  financialYearStartIso,
  mergeSupplierOptions,
  statementSummary,
  suppliersFromAgeing,
  suppliersFromLedgers,
} from '@/lib/accountsPayables';
import {
  DateRange,
  DeniedCard,
  LoadError,
  PageHeader,
  Panel,
  StatTile,
  TabBar,
  errorText,
} from '@/components/accounts/AccountsParts';
import { CsvButton, SectionTitle } from '@/components/accounts/ListParts';

type Tab = 'statement' | 'ageing' | 'due';
const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ['statement', 'Statement'],
  ['ageing', 'Payables ageing'],
  ['due', 'Due schedule'],
];

const HORIZONS = [7, 15, 30, 60, 90] as const;

/**
 * What the clinic owes each distributor, three ways: one supplier's running
 * statement, the whole book aged by how late it is, and what falls due next.
 *
 * `?supplier=<id>&tab=ageing|due` so a supplier's statement can be linked to.
 */
export default function SupplierLedgerPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the supplier ledger…</div>}>
      <SupplierLedgerScreen />
    </Suspense>
  );
}

function SupplierLedgerScreen() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy.controller.ts: suppliers/:id/statement (L3554), payables/ageing
  // (L3527) and payables/due-schedule (L3503) each accept
  // `tenant:pharmacy.accounting:read` (CAN_VIEW_ACCOUNTING) or
  // `tenant:pharmacy.inventory:purchase` (CAN_EDIT_PURCHASE_PTR).
  const canBooks = hasAccess('CAN_VIEW_ACCOUNTING');
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canView = canBooks || canPurchase;
  // suppliers/options takes stock, purchase or accounting:read, so every role
  // that can open this page can read the directory. The ledger and ageing
  // names below stay merged in as a fallback (a supplier made inactive since
  // still has bills here).
  const canDirectory = canView || hasAccess('CAN_MANAGE_STOCK');

  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const supplierId = params.get('supplier') ?? '';
  const tabParam = params.get('tab');
  const tab: Tab = tabParam === 'ageing' || tabParam === 'due' ? tabParam : 'statement';

  const navigate = (next: { supplier?: string; tab?: Tab }) => {
    const query = new URLSearchParams();
    const nextSupplier = next.supplier ?? supplierId;
    const nextTab = next.tab ?? tab;
    if (nextSupplier) query.set('supplier', nextSupplier);
    if (nextTab !== 'statement') query.set('tab', nextTab);
    const qs = query.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const [asOf, setAsOf] = useState(todayIso());
  const [from, setFrom] = useState(financialYearStartIso(todayIso()));
  const [to, setTo] = useState(todayIso());
  const [horizon, setHorizon] = useState<number>(30);

  const [options, setOptions] = useState<SupplierOption[]>([]);
  const [ageing, setAgeing] = useState<PayablesAgeing | null>(null);
  const [ageingError, setAgeingError] = useState<string | null>(null);
  const [isAgeingLoading, setIsAgeingLoading] = useState(true);

  // The ageing is loaded whatever the tab: it names suppliers for the picker
  // and gives the statement its overdue strip.
  const loadAgeing = useCallback(async () => {
    if (!canView) {
      setIsAgeingLoading(false);
      return;
    }
    setIsAgeingLoading(true);
    setAgeingError(null);
    const [directory, ledgers, book] = await Promise.allSettled([
      canDirectory ? accountsApi.supplierOptions() : Promise.resolve([]),
      canBooks ? accountsApi.ledgers({ partyOnly: true }) : Promise.resolve([]),
      accountsApi.payablesAgeing({ asOfDate: asOf }),
    ]);
    const ageingData = book.status === 'fulfilled' ? book.value : null;
    setAgeing(ageingData);
    if (book.status === 'rejected') setAgeingError(errorText(book.reason, 'The payables ageing could not be loaded.'));
    setOptions(
      mergeSupplierOptions(
        directory.status === 'fulfilled' ? directory.value : [],
        ledgers.status === 'fulfilled' ? suppliersFromLedgers(ledgers.value) : [],
        suppliersFromAgeing(ageingData),
      ),
    );
    setIsAgeingLoading(false);
  }, [canView, canDirectory, canBooks, asOf]);

  useLoadEffect(loadAgeing, [loadAgeing]);

  const selected = options.find((option) => option.id === supplierId) ?? null;

  if (!canView) {
    return (
      <DeniedCard
        title="The supplier ledger is not part of your role"
        help={permissionHelp('read supplier ledgers', currentUser?.role, [
          'tenant:pharmacy.accounting:read',
          'tenant:pharmacy.inventory:purchase',
        ])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={Truck}
        tone="warning"
        title="Supplier ledger"
        subtitle={selected ? `${selected.name} — bills, payments and debit notes, with a running balance.` : 'What the clinic owes each distributor, and when.'}
        actions={
          <div className="w-72">
            <SelectBox
              value={supplierId}
              onChange={(value) => navigate({ supplier: value, tab: value && tab !== 'statement' ? tab : 'statement' })}
              aria-label="Supplier"
            >
              <option value="">{options.length ? 'Pick a supplier…' : isAgeingLoading ? 'Loading suppliers…' : 'No suppliers found'}</option>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                  {option.code ? ` (${option.code})` : ''}
                </option>
              ))}
            </SelectBox>
          </div>
        }
      />

      <TabBar<Tab> tabs={TABS} value={tab} onChange={(next) => navigate({ tab: next })} />

      {tab === 'statement' && (
        <StatementTab
          supplierId={supplierId}
          from={from}
          to={to}
          onFrom={setFrom}
          onTo={setTo}
          ageingRow={ageingFor(ageing, supplierId || null)}
        />
      )}
      {tab === 'ageing' && (
        <AgeingTab
          ageing={ageing}
          error={ageingError}
          isLoading={isAgeingLoading}
          asOf={asOf}
          onAsOf={setAsOf}
          selectedId={supplierId}
          onRetry={() => void loadAgeing()}
          onPick={(id) => navigate({ supplier: id, tab: 'statement' })}
        />
      )}
      {tab === 'due' && (
        <DueTab
          asOf={asOf}
          onAsOf={setAsOf}
          horizon={horizon}
          onHorizon={setHorizon}
          supplierId={supplierId}
          supplierName={selected?.name ?? null}
          onPick={(id) => navigate({ supplier: id, tab: 'statement' })}
        />
      )}
    </div>
  );
}

type StatementColumn = 'date' | 'kind' | 'reference' | 'credit' | 'debit';
const STATEMENT_DIRECTIONS = { date: 'ASC', kind: 'ASC', reference: 'ASC', credit: 'DESC', debit: 'DESC' } as const;

const KIND_TONE: Record<string, string> = {
  Bill: 'text-warning-emphasis',
  Payment: 'text-success-emphasis',
};

/** The opening balance is drawn as the first line of a chronological statement. */
const isOpeningLine = (row: SupplierStatementRow & { isOpeningLine?: boolean }) => row.isOpeningLine === true;

const STATEMENT_COLUMNS: ColumnDef<SupplierStatementRow & { isOpeningLine?: boolean }>[] = [
  {
    id: 'date',
    header: 'Date',
    enableSorting: true,
    meta: { className: 'text-xs tabular-nums' },
    cell: ({ row: { original: row } }) => formatDate(row.date),
  },
  {
    id: 'kind',
    header: 'Entry',
    enableSorting: true,
    meta: { className: 'text-xs' },
    cell: ({ row: { original: row } }) =>
      isOpeningLine(row) ? (
        'Opening balance'
      ) : (
        <span className={`font-bold ${KIND_TONE[row.kind] ?? 'text-primary-emphasis'}`}>{row.kind}</span>
      ),
  },
  {
    id: 'reference',
    header: 'Reference',
    enableSorting: true,
    meta: { className: 'text-xs tabular-nums' },
    cell: ({ row: { original: row } }) => (isOpeningLine(row) ? '' : row.reference || '—'),
  },
  {
    id: 'narration',
    header: 'Narration',
    meta: { className: 'text-xs' },
    cell: ({ row: { original: row } }) =>
      isOpeningLine(row) ? (
        ''
      ) : (
        <div className="max-w-72 truncate" title={row.narration ?? undefined}>
          {row.narration ?? '—'}
        </div>
      ),
  },
  {
    id: 'credit',
    header: 'Billed (Cr)',
    enableSorting: true,
    meta: { align: 'right', className: 'text-xs tabular-nums' },
    cell: ({ row: { original: row } }) => (row.credit ? money(row.credit) : ''),
  },
  {
    id: 'debit',
    header: 'Paid / returned (Dr)',
    enableSorting: true,
    meta: { align: 'right', className: 'text-xs tabular-nums' },
    cell: ({ row: { original: row } }) => (row.debit ? money(row.debit) : ''),
  },
  {
    id: 'balance',
    header: 'Balance',
    meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
    cell: ({ row: { original: row } }) => money(row.balance),
  },
];

function StatementTab({
  supplierId,
  from,
  to,
  onFrom,
  onTo,
  ageingRow,
}: {
  supplierId: string;
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
  ageingRow: SupplierAgeing | null;
}) {
  const [statement, setStatement] = useState<SupplierStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    if (!supplierId || !from || !to) {
      setStatement(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setStatement(await accountsApi.supplierStatement(supplierId, { dateFrom: from, dateTo: to }));
    } catch (failure) {
      setStatement(null);
      setError(errorText(failure, 'The statement could not be built.'));
    } finally {
      setIsLoading(false);
    }
  }, [supplierId, from, to]);

  useLoadEffect(load, [load]);

  const summary = statementSummary(statement);
  const [sort, setSort] = usePersistentSort<StatementColumn>(
    'accounts.supplierLedger.statement',
    { column: 'date', direction: 'ASC' },
    STATEMENT_DIRECTIONS,
  );
  const onSort = (column: StatementColumn) =>
    setSort((current) => toggleSort(current, column, STATEMENT_DIRECTIONS));
  const chronological = sort.column === 'date' && sort.direction === 'ASC';
  const rows = useMemo(() => {
    const all = statement?.rows ?? [];
    if (chronological) {
      // The opening balance heads a chronological statement, so the running
      // balance reads on from it; in any other order it would sit nowhere.
      return statement
        ? [
            {
              date: statement.period.from,
              kind: 'Opening' as const,
              reference: '',
              narration: null,
              credit: 0,
              debit: 0,
              balance: statement.openingBalance,
              isOpeningLine: true,
            },
            ...all,
          ]
        : all;
    }
    return sortRows<SupplierStatementRow>(
      all,
      (row) => (sort.column === 'credit' || sort.column === 'debit' ? row[sort.column] || null : row[sort.column]),
      sort.direction,
    );
  }, [statement, sort, chronological]);
  const paged = usePagedRows(rows, `${supplierId}|${from}|${to}|${sort.column}|${sort.direction}`);

  const defaultFrom = financialYearStartIso(todayIso());
  const isFiltered = from !== defaultFrom || to !== todayIso();
  const resetFilters = () => {
    onFrom(defaultFrom);
    onTo(todayIso());
  };

  if (!supplierId) {
    return (
      <Notice tone="info" icon={Info}>
        Pick a supplier above for their statement, or open the payables ageing to see who is owed most.
      </Notice>
    );
  }

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <StatTile label="Opening balance" value={statement ? money(summary.opening) : '—'} />
        <StatTile label="Billed" value={statement ? money(summary.billed) : '—'} tone="text-warning-emphasis" />
        <StatTile label="Paid" value={statement ? money(summary.paid) : '—'} tone="text-success-emphasis" />
        <StatTile label="Debit notes" value={statement ? money(summary.debitNotes) : '—'} tone="text-primary-emphasis" />
        <StatTile
          label="Closing balance"
          value={statement ? money(summary.closing) : '—'}
          tone={summary.closing > 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}
          hint={summary.closing < 0 ? 'Paid in advance / on account' : summary.closing > 0 ? 'Owed to the supplier' : undefined}
        />
      </div>

      {ageingRow && (
        <div className="glass-panel p-3 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
          <span className="font-bold text-foreground">Outstanding today {money(ageingRow.outstanding)}</span>
          {ageingRow.buckets
            .filter((bucket) => bucket.outstanding > 0)
            .map((bucket) => (
              <span key={bucket.bucket} className="text-muted-foreground">
                {bucket.label}: <span className="text-foreground font-bold">{money(bucket.outstanding)}</span> ({count(bucket.billCount)})
              </span>
            ))}
          {ageingRow.oldestOverdueDays > 0 && (
            <span className="text-danger-emphasis font-bold">Oldest {count(ageingRow.oldestOverdueDays)} days overdue</span>
          )}
        </div>
      )}

      {statement && statement.discountNotInCost.amount > 0 && (
        <Notice tone="warning">{statement.discountNotInCost.note}</Notice>
      )}

      <section className="space-y-3">
        <SectionTitle
          title="Statement"
          hint="A bill raises what is owed; a payment or a debit note (goods returned) reduces it."
        />
        <DataTableToolbar
          filters={
            <div className="flex items-center gap-2 text-xs">
              <DateRange from={from} to={to} onFrom={onFrom} onTo={onTo} />
            </div>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <CsvButton
              name={`supplier-statement-${(statement?.supplierName ?? 'supplier').replace(/\W+/g, '-')}-${from}-${to}.csv`}
              rows={(statement?.rows ?? []).map((row) => ({
                date: row.date,
                kind: row.kind,
                reference: row.reference,
                narration: row.narration ?? '',
                billed: row.credit || '',
                paid: row.debit || '',
                balance: row.balance,
              }))}
            />
          }
        />
        <DataTable
          columns={STATEMENT_COLUMNS}
          data={paged.pageRows}
          loading={isLoading}
          loadingText="Building the statement…"
          noun="entries"
          stickyLastColumn={false}
          rowClassName={(row) => (isOpeningLine(row) ? 'bg-muted/40 font-bold text-foreground' : 'text-foreground')}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as StatementColumn)}
          emptyState="No bills, payments or debit notes in this period."
          footerContent={
            statement ? (
              statement.rows.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 text-xs tabular-nums font-black text-primary-emphasis">
                  <span>Totals &amp; closing balance</span>
                  <span className="flex flex-wrap gap-x-5">
                    <span>Billed {money(statement.totalCredit)}</span>
                    <span>Paid / returned {money(statement.totalDebit)}</span>
                    <span>Closing {money(statement.closingBalance)}</span>
                  </span>
                </div>
              ) : (
                <p className="text-center text-xs text-muted-foreground">
                  No bills, payments or debit notes in this period.
                </p>
              )
            ) : undefined
          }
        />
      </section>
    </div>
  );
}

type AgeingColumn = 'supplierName' | 'outstanding' | 'oldestOverdueDays';
const AGEING_DIRECTIONS = { supplierName: 'ASC', outstanding: 'DESC', oldestOverdueDays: 'DESC' } as const;

function AgeingTab({
  ageing,
  error,
  isLoading,
  asOf,
  onAsOf,
  selectedId,
  onRetry,
  onPick,
}: {
  ageing: PayablesAgeing | null;
  error: string | null;
  isLoading: boolean;
  asOf: string;
  onAsOf: (value: string) => void;
  selectedId: string;
  onRetry: () => void;
  onPick: (supplierId: string) => void;
}) {
  const [sort, setSort] = usePersistentSort<AgeingColumn>(
    'accounts.supplierLedger.ageing',
    { column: 'oldestOverdueDays', direction: 'DESC' },
    AGEING_DIRECTIONS,
  );
  const onSort = (column: AgeingColumn) => setSort((current) => toggleSort(current, column, AGEING_DIRECTIONS));
  const rows = useMemo(
    () => sortRows(ageing?.suppliers ?? [], (row) => row[sort.column], sort.direction),
    [ageing, sort],
  );
  const paged = usePagedRows(rows, `${asOf}|${sort.column}|${sort.direction}`);
  const bucketLabels = useMemo(() => ageing?.totals ?? [], [ageing]);

  const columns = useMemo<ColumnDef<SupplierAgeing>[]>(
    () => [
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-xs font-bold' },
        cell: ({ row: { original: row } }) => row.supplierName,
      },
      ...bucketLabels.map(
        (bucket): ColumnDef<SupplierAgeing> => ({
          id: `bucket:${bucket.bucket}`,
          header: bucket.label,
          meta: { align: 'right', className: 'text-xs tabular-nums' },
          cell: ({ row: { original: row } }) => {
            const outstanding = row.buckets.find((entry) => entry.bucket === bucket.bucket)?.outstanding ?? 0;
            return outstanding ? money(outstanding) : <span className="text-muted-foreground">—</span>;
          },
        }),
      ),
      {
        id: 'outstanding',
        header: 'Outstanding',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => money(row.outstanding),
      },
      {
        id: 'oldestOverdueDays',
        header: 'Oldest overdue',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <span className={row.oldestOverdueDays > 60 ? 'text-danger-emphasis font-bold' : ''}>
            {row.oldestOverdueDays ? `${count(row.oldestOverdueDays)} d` : '—'}
          </span>
        ),
      },
    ],
    [bucketLabels],
  );

  const isFiltered = asOf !== todayIso();

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={onRetry} />}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <StatTile label="Total payable" value={ageing ? money(ageing.outstanding) : '—'} tone="text-warning-emphasis" />
        {bucketLabels.map((bucket) => (
          <StatTile
            key={bucket.bucket}
            label={bucket.label}
            value={money(bucket.outstanding)}
            tone={
              bucket.bucket === 'notDue'
                ? 'text-success-emphasis'
                : bucket.bucket === 'over90' || bucket.bucket === 'days61To90'
                  ? 'text-danger-emphasis'
                  : 'text-foreground'
            }
            hint={`${count(bucket.billCount)} bills`}
          />
        ))}
      </div>

      <section className="space-y-3">
        <SectionTitle
          title="Payables ageing"
          hint="Aged from each bill's due date. A bill due today is not overdue. Click a supplier for their statement."
        />
        <DataTableToolbar
          filters={<AsOfInput asOf={asOf} onAsOf={onAsOf} />}
          isFiltered={isFiltered}
          onReset={() => onAsOf(todayIso())}
          onRefresh={onRetry}
          isRefreshing={isLoading}
          actions={
            <CsvButton
              name={`payables-ageing-${asOf}.csv`}
              rows={rows.map((row) => ({
                supplier: row.supplierName,
                outstanding: row.outstanding,
                oldestOverdueDays: row.oldestOverdueDays,
                ...Object.fromEntries(row.buckets.map((bucket) => [bucket.label, bucket.outstanding])),
              }))}
            />
          }
        />
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.supplierId}
          onRowClick={(row) => onPick(row.supplierId)}
          rowClassName={(row) => `text-foreground ${row.supplierId === selectedId ? 'bg-primary/5' : ''}`}
          loading={isLoading}
          loadingText="Ageing the payables…"
          noun="suppliers"
          stickyLastColumn={false}
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => onSort(column as AgeingColumn)}
          emptyState="Nothing is owed to any supplier."
        />
      </section>

      {ageing && ageing.pendingReturnCredits.length > 0 && (
        <Panel title={`Returns awaiting credit — ${money(ageing.pendingReturnTotal)}`} hint={ageing.pendingReturnNote} flush>
          <table className="w-full text-left text-xs">
            <tbody className="divide-y divide-border tabular-nums">
              {ageing.pendingReturnCredits.map((row) => (
                <tr key={row.supplierId} className="hover:bg-muted text-foreground cursor-pointer" onClick={() => onPick(row.supplierId)}>
                  <td className="py-2.5 px-3 font-bold">{row.supplierName}</td>
                  <td className="py-2.5 px-3 text-right text-primary-emphasis font-bold">{money(row.claimedAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}

function AsOfInput({ asOf, onAsOf }: { asOf: string; onAsOf: (value: string) => void }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-muted-foreground">As of</span>
      <div className="w-36">
        <input
          type="date"
          value={asOf}
          onChange={(event) => onAsOf(event.target.value)}
          aria-label="As of date"
          className={`${compactInputClass} tabular-nums`}
        />
      </div>
    </div>
  );
}

const DEFAULT_HORIZON = 30;
const HORIZON_OPTIONS = HORIZONS.map((days) => ({ value: String(days), label: `Next ${days} days` }));

function daysToDueText(daysToDue: number | null): string {
  if (daysToDue === null) return 'No due date';
  if (daysToDue < 0) return `${count(-daysToDue)} d overdue`;
  if (daysToDue === 0) return 'Due today';
  return `in ${count(daysToDue)} d`;
}

function DueTab({
  asOf,
  onAsOf,
  horizon,
  onHorizon,
  supplierId,
  supplierName,
  onPick,
}: {
  asOf: string;
  onAsOf: (value: string) => void;
  horizon: number;
  onHorizon: (value: number) => void;
  supplierId: string;
  supplierName: string | null;
  onPick: (supplierId: string) => void;
}) {
  const [schedule, setSchedule] = useState<DueSchedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [onlySelected, setOnlySelected] = useState(true);
  const [open, setOpen] = useState<DueScheduleSupplier | null>(null);

  const scopedSupplierId = onlySelected && supplierId ? supplierId : null;
  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setSchedule(
        await accountsApi.dueSchedule({
          asOfDate: asOf,
          withinDays: horizon,
          // Filtered on the server; `dueScheduleFor` below is then a no-op guard.
          ...(scopedSupplierId ? { supplierId: scopedSupplierId } : {}),
        }),
      );
    } catch (failure) {
      setSchedule(null);
      setError(errorText(failure, 'The due schedule could not be built.'));
    } finally {
      setIsLoading(false);
    }
  }, [asOf, horizon, scopedSupplierId]);

  useLoadEffect(load, [load]);

  const narrowed = dueScheduleFor(schedule, scopedSupplierId);
  const paged = usePagedRows(narrowed.suppliers, `${asOf}|${horizon}|${onlySelected ? supplierId : ''}`);

  const columns = useMemo<ColumnDef<DueScheduleSupplier>[]>(
    () => [
      {
        id: 'supplierName',
        header: 'Supplier',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <button type="button" onClick={() => onPick(row.supplierId)} className="font-bold hover:text-primary-emphasis">
            {row.supplierName}
          </button>
        ),
      },
      {
        id: 'earliestDueDate',
        header: 'Earliest due',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.earliestDueDate),
      },
      {
        id: 'overdue',
        header: 'Overdue',
        meta: { align: 'right', className: 'text-xs tabular-nums text-danger-emphasis' },
        cell: ({ row: { original: row } }) => (row.overdue ? money(row.overdue) : '—'),
      },
      {
        id: 'dueWithinHorizon',
        header: 'Due in window',
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.dueWithinHorizon),
      },
      {
        id: 'availableCredit',
        header: 'Debit notes',
        meta: { align: 'right', className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => (row.availableCredit ? money(row.availableCredit) : '—'),
      },
      {
        id: 'cashRequired',
        header: 'Cash required',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => money(row.cashRequired),
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.supplierName}`}
            actions={[
              {
                label: `Show bills (${count(row.bills.length)})`,
                icon: ListTree,
                onSelect: () => setOpen(row),
              },
              {
                label: 'Open statement',
                icon: FileText,
                onSelect: () => onPick(row.supplierId),
              },
            ]}
          />
        ),
      },
    ],
    [onPick],
  );

  const isFiltered = asOf !== todayIso() || horizon !== DEFAULT_HORIZON || (Boolean(supplierId) && !onlySelected);
  const resetFilters = () => {
    onAsOf(todayIso());
    onHorizon(DEFAULT_HORIZON);
    setOnlySelected(true);
  };

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <StatTile label="Overdue" value={schedule ? money(narrowed.totals.overdue) : '—'} tone="text-danger-emphasis" />
        <StatTile
          label={`Due within ${horizon} days`}
          value={schedule ? money(narrowed.totals.dueWithinHorizon) : '—'}
          tone="text-warning-emphasis"
          hint="Including overdue"
        />
        <StatTile
          label="Debit notes to set off"
          value={schedule ? money(narrowed.totals.availableCredit) : '—'}
          tone="text-primary-emphasis"
        />
        <StatTile
          label="Cash required"
          value={schedule ? money(narrowed.totals.cashRequired) : '—'}
          tone="text-foreground"
          hint="What has to be in the bank"
        />
      </div>

      {schedule && (!onlySelected || !supplierId) && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          {schedule.buckets.map((bucket) => (
            <StatTile key={bucket.key} label={bucket.label} value={money(bucket.amount)} hint={`${count(bucket.billCount)} bills`} />
          ))}
        </div>
      )}

      {schedule?.note && <Notice tone="muted" icon={Info}>{schedule.note}</Notice>}

      <section className="space-y-3">
        <SectionTitle
          title="Payment plan"
          hint="Bills overdue or falling due in the window, by supplier. Show a row's bills from its actions."
        />
        <DataTableToolbar
          filters={
            <>
              <AsOfInput asOf={asOf} onAsOf={onAsOf} />
              <DataTableFilter
                label="Plan ahead"
                value={String(horizon)}
                onChange={(value) => onHorizon(Number(value))}
                options={HORIZON_OPTIONS}
                className="w-full sm:w-36"
              />
              {supplierId && (
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" checked={onlySelected} onChange={(event) => setOnlySelected(event.target.checked)} />
                  Only {supplierName ?? 'this supplier'}
                </label>
              )}
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            <CsvButton
              name={`due-schedule-${asOf}-${horizon}d.csv`}
              rows={narrowed.suppliers.flatMap((row) =>
                row.bills.map((bill) => ({
                  supplier: row.supplierName,
                  bill: bill.billNo,
                  billDate: bill.billDate,
                  dueDate: bill.dueDate ?? '',
                  daysToDue: bill.daysToDue ?? '',
                  outstanding: bill.outstanding,
                })),
              )}
            />
          }
        />
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.supplierId}
          rowClassName={() => 'text-foreground'}
          loading={isLoading}
          loadingText="Planning payments…"
          noun="suppliers"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          emptyState={supplierId && onlySelected ? 'Nothing falls due to this supplier in the window.' : 'Nothing falls due in the window.'}
        />
      </section>

      {open && (
        <Modal
          title={`${open.supplierName} — bills`}
          description={`${count(open.bills.length)} bill${open.bills.length === 1 ? '' : 's'} overdue or due in the window · cash required ${money(open.cashRequired)}`}
          icon={ListTree}
          size="lg"
          onClose={() => setOpen(null)}
        >
          <table className="w-full text-xs tabular-nums">
            <tbody className="divide-y divide-border">
              {open.bills.map((bill) => (
                <tr key={bill.billId}>
                  <td className="py-1.5 pr-3 font-bold">{bill.billNo}</td>
                  <td className="py-1.5 pr-3 text-muted-foreground">Billed {formatDate(bill.billDate)}</td>
                  <td className="py-1.5 pr-3">Due {formatDate(bill.dueDate)}</td>
                  <td
                    className={`py-1.5 pr-3 ${
                      bill.daysToDue !== null && bill.daysToDue < 0 ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'
                    }`}
                  >
                    {daysToDueText(bill.daysToDue)}
                  </td>
                  <td className="py-1.5 text-right font-bold">{money(bill.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Modal>
      )}
    </div>
  );
}
