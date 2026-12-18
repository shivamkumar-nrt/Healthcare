'use client';

import React, { useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  Loader2,
  Lock,
  Plus,
  Replace,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, type Medicine } from '@/lib/pharmacyApi';
import { stockCareApi, type SubstituteOption, type SubstitutionRule } from '@/lib/api/stockCareApi';
import { filterRules, medicineLabel, sortRows, substitutionProblem, TONE_BADGE } from '@/lib/stockCare';
import { formatDate, money, showQty } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useTypeahead } from '@/lib/useTypeahead';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import {
  Field,
  FormSection,
  Modal,
  Notice,
  Toggle,
  buttonClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';

/** The pharmacy's own permission that approves and withdraws substitutions. No PermissionKey maps to it. */
const PRESCRIPTION_SLUG = 'tenant:pharmacy.substitutions:approve';

type RuleColumn = 'prescribed' | 'substitute' | 'approvedAt' | 'approvedByName' | 'updatedAt';
const RULE_DIRECTIONS: SortDirections<RuleColumn> = {
  prescribed: 'ASC',
  substitute: 'ASC',
  approvedAt: 'DESC',
  approvedByName: 'ASC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const RULE_DEFAULT_SORT: TableSort<RuleColumn> = { column: 'updatedAt', direction: 'DESC' };

const ruleSortKey = (rule: SubstitutionRule, column: RuleColumn): unknown => {
  if (column === 'prescribed') return rule.prescribedMedicine?.name ?? null;
  if (column === 'substitute') return rule.substituteMedicine?.name ?? null;
  if (column === 'updatedAt') return Date.parse(rule.updatedAt ?? rule.approvedAt) || null;
  return rule[column];
};

/** The API sends the whole record, `updatedAt` included; the shared type lacks it. */
type RuleRow = SubstitutionRule & { updatedAt?: string };

/** The lookup's answer: in-stock first, as the server orders it. */
const OPTION_COLUMNS: ColumnDef<SubstituteOption>[] = [
  {
    id: 'substitute',
    header: 'Substitute',
    meta: { className: 'font-semibold text-foreground' },
    cell: ({ row: { original: option } }) => medicineLabel(option),
  },
  {
    id: 'stockQty',
    header: 'In stock',
    meta: { align: 'right', className: 'whitespace-nowrap tabular-nums' },
    cell: ({ row: { original: option } }) => (
      <span
        className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${
          option.stockQty > 0 ? TONE_BADGE.success : TONE_BADGE.danger
        }`}
      >
        {option.stockQty > 0 ? showQty(option.stockQty, { unitsPerPack: option.unitsPerPurchaseUnit, packLabel: option.purchaseUnitLabel, unitLabel: option.salesUnitLabel }) : 'Out'}
      </span>
    ),
  },
  {
    id: 'sellingPrice',
    header: 'Selling price',
    meta: { align: 'right', className: 'tabular-nums text-foreground' },
    cell: ({ row: { original: option } }) => money(option.sellingPrice),
  },
  {
    id: 'approvedByName',
    header: 'Approved by',
    meta: { className: 'text-xs text-muted-foreground' },
    cell: ({ row: { original: option } }) => option.approvedByName,
  },
];

/**
 * Substitute medicines — the doctor-approved list of what may be handed over
 * when the prescribed item is not on the shelf (§5.2).
 *
 * The pair is what is approved, never the salt: two products with one
 * composition can still differ in strength or release. The lookup answers the
 * counter's question — "what can I give instead of this?" — in-stock first,
 * with price. Approving and withdrawing are the prescriber's to do.
 */
export default function SubstitutesPage() {
  const { currentUser, hasAccess, hasSlug } = useRBAC();
  const toast = useToast();

  // GET substitutions takes dispensing or stock (controller L3139-3142).
  const canList = hasAccess('CAN_VIEW_STOCK_OPERATIONS');
  // GET substitutions/options takes dispensing alone (controller L3157).
  const canLookup = hasAccess('CAN_ISSUE_STOCK');
  // POST and DELETE substitutions take the prescription permission (controller L3189, L3206).
  const canApprove = hasSlug(PRESCRIPTION_SLUG);
  const approveHelp = permissionHelp('approve or withdraw substitutions', currentUser?.role, [PRESCRIPTION_SLUG]);

  const [rules, setRules] = useState<RuleRow[]>([]);
  const [includeWithdrawn, setIncludeWithdrawn] = useState(false);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [isCreating, setIsCreating] = useState(false);

  const load = useCallback(async () => {
    if (!canList) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setRules(await stockCareApi.substitutions({ includeInactive: includeWithdrawn }));
    } catch (loadError) {
      setRules([]);
      setError(loadError instanceof Error ? loadError.message : 'Could not load the substitution list.');
    } finally {
      setIsLoading(false);
    }
  }, [canList, includeWithdrawn]);

  useLoadEffect(load, [load, version]);

  const [sort, setSort] = usePersistentSort('substitutes.rules', RULE_DEFAULT_SORT, RULE_DIRECTIONS);
  const shown = useMemo(
    () =>
      sortRows(
        // The same records back, so they still carry `updatedAt`.
        filterRules(rules, search) as RuleRow[],
        (rule) => ruleSortKey(rule, sort.column),
        sort.direction,
      ),
    [rules, search, sort],
  );
  const paged = usePagedRows(shown, `${search.trim()}|${includeWithdrawn}|${sort.column}:${sort.direction}`);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as RuleColumn, RULE_DIRECTIONS));

  const isFiltered = search.trim() !== '' || includeWithdrawn;
  const resetFilters = () => {
    setSearch('');
    setIncludeWithdrawn(false);
  };

  const withdraw = useCallback(
    async (rule: SubstitutionRule) => {
      const pair = `${medicineLabel(rule.prescribedMedicine)} → ${medicineLabel(rule.substituteMedicine)}`;
      if (!window.confirm(`Withdraw approval for ${pair}? Bills already made under it stay explained.`)) return;
      const done = await toast.run(() => stockCareApi.withdrawSubstitution(rule.id), {
        success: 'Approval withdrawn.',
        failure: 'Could not withdraw it.',
        forbidden: approveHelp,
      });
      if (done !== null) setVersion((value) => value + 1);
    },
    [toast, approveHelp],
  );

  const reinstate = useCallback(
    async (rule: SubstitutionRule) => {
      const done = await toast.run(
        () =>
          stockCareApi.createSubstitution({
            prescribedMedicineId: rule.prescribedMedicineId,
            substituteMedicineId: rule.substituteMedicineId,
            isBidirectional: rule.isBidirectional,
            ...(rule.notes ? { notes: rule.notes } : {}),
          }),
        { success: 'Approval reinstated in your name.', failure: 'Could not reinstate it.', forbidden: approveHelp },
      );
      if (done !== null) setVersion((value) => value + 1);
    },
    [toast, approveHelp],
  );

  const columns = useMemo<ColumnDef<RuleRow>[]>(
    () => [
      {
        id: 'prescribed',
        header: 'Prescribed',
        enableSorting: true,
        cell: ({ row: { original: rule } }) => (
          <>
            <div className="font-semibold text-foreground">{medicineLabel(rule.prescribedMedicine)}</div>
            <div className="text-xs text-muted-foreground tabular-nums">{rule.prescribedMedicine?.code ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'way',
        header: 'Way',
        meta: { align: 'center', className: 'text-muted-foreground' },
        cell: ({ row: { original: rule } }) => (
          <span title={rule.isBidirectional ? 'Either way round' : 'One way only'}>
            {rule.isBidirectional ? <ArrowLeftRight className="w-4 h-4 inline" /> : <ArrowRight className="w-4 h-4 inline" />}
          </span>
        ),
      },
      {
        id: 'substitute',
        header: 'May be given',
        enableSorting: true,
        cell: ({ row: { original: rule } }) => (
          <>
            <div className="font-semibold text-foreground">{medicineLabel(rule.substituteMedicine)}</div>
            <div className="text-xs text-muted-foreground tabular-nums">{rule.substituteMedicine?.code ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'approvedByName',
        header: 'Approved by',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: rule } }) => rule.approvedByName,
      },
      {
        id: 'approvedAt',
        header: 'On',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: rule } }) => formatDate(rule.approvedAt),
      },
      {
        id: 'notes',
        header: 'Notes',
        meta: {
          headerClassName: 'hidden lg:table-cell',
          className: 'text-xs text-muted-foreground hidden lg:table-cell min-w-[11rem] max-w-[16rem]',
          wrap: true,
        },
        cell: ({ row: { original: rule } }) => <div className="line-clamp-2">{rule.notes ?? '—'}</div>,
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center' },
        cell: ({ row: { original: rule } }) => (
          <span
            className={`px-2 py-0.5 rounded-sm border text-[11px] font-black ${
              rule.isActive ? TONE_BADGE.success : TONE_BADGE.muted
            }`}
          >
            {rule.isActive ? 'Approved' : 'Withdrawn'}
          </span>
        ),
      },
      dateModifiedColumn<RuleRow>((rule) => rule.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: rule } }) =>
          !canApprove ? (
            <span className="text-[11px] text-muted-foreground">—</span>
          ) : rule.isActive ? (
            <button onClick={() => void withdraw(rule)} className={smallButtonClass.secondary}>
              <X className="w-3.5 h-3.5 text-danger-emphasis" /> Withdraw
            </button>
          ) : (
            <button onClick={() => void reinstate(rule)} className={smallButtonClass.secondary}>
              <Undo2 className="w-3.5 h-3.5 text-success-emphasis" /> Reinstate
            </button>
          ),
      },
    ],
    [canApprove, withdraw, reinstate],
  );

  if (!canList && !canLookup) {
    return (
      <PermissionNote>
        {permissionHelp('open substitute medicines', currentUser?.role, [
          'tenant:pharmacy.dispensing:issue',
          'tenant:pharmacy.inventory:stock',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-primary/10 border border-primary/30 rounded-xl text-primary-emphasis">
            <Replace className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Substitute medicines</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              What may be dispensed in place of a prescribed item — only pairs a doctor has approved.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setIsCreating(true)}
            disabled={!canApprove}
            title={canApprove ? undefined : approveHelp}
            className={buttonClass.primary}
          >
            {canApprove ? <Plus className="w-4 h-4" /> : <Lock className="w-4 h-4" />} Approve a substitution
          </button>
        </div>
      </div>

      {!canApprove && <PermissionNote>{approveHelp}</PermissionNote>}

      <LookupPanel canLookup={canLookup} lookupHelp={permissionHelp('look up substitutes', currentUser?.role, ['tenant:pharmacy.dispensing:issue'])} />

      {canList ? (
        <>
          <div className="space-y-3">
            <DataTableToolbar
              search={search}
              onSearchChange={setSearch}
              searchPlaceholder="Medicine, code, approver or note…"
              filters={<Toggle label="Show withdrawn" on={includeWithdrawn} onChange={setIncludeWithdrawn} />}
              isFiltered={isFiltered}
              onReset={resetFilters}
              onRefresh={() => setVersion((value) => value + 1)}
              isRefreshing={isLoading}
            />

            {error && <Notice tone="danger">{error}</Notice>}

            <DataTable
              columns={columns}
              data={paged.pageRows}
              getRowId={(rule) => rule.id}
              rowClassName={(rule) => (rule.isActive ? '' : 'opacity-60')}
              loading={isLoading}
              loadingText="Loading approvals…"
              noun="approvals"
              total={paged.total}
              page={paged.page}
              pageSize={paged.pageSize}
              onPageChange={paged.setPage}
              onPageSizeChange={paged.setPageSize}
              sort={sort}
              onSort={onSort}
              emptyState={rules.length === 0 ? 'No substitution has been approved yet.' : 'Nothing matches that search.'}
            />
          </div>
        </>
      ) : (
        <PermissionNote>
          {permissionHelp('see the approval list', currentUser?.role, [
            'tenant:pharmacy.dispensing:issue',
            'tenant:pharmacy.inventory:stock',
          ])}
        </PermissionNote>
      )}

      {isCreating && canApprove && (
        <ApproveModal
          onClose={() => setIsCreating(false)}
          onSaved={() => {
            setIsCreating(false);
            setVersion((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function LookupPanel({ canLookup, lookupHelp }: { canLookup: boolean; lookupHelp: string }) {
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [options, setOptions] = useState<SubstituteOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canLookup || !medicine) {
      setOptions([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setOptions(await stockCareApi.substituteOptions(medicine.id));
    } catch (loadError) {
      setOptions([]);
      setError(loadError instanceof Error ? loadError.message : 'Could not look up substitutes.');
    } finally {
      setIsLoading(false);
    }
  }, [canLookup, medicine]);

  useLoadEffect(load, [load]);

  return (
    <FormSection
      title="Find a substitute"
      hint="Pick the prescribed item; approved substitutes are listed with what is on the shelf first."
      icon={Search}
    >
      {!canLookup ? (
        <PermissionNote>{lookupHelp}</PermissionNote>
      ) : (
        <div className="space-y-4">
          <div className="max-w-xl">
            <MedicinePicker value={medicine} onChange={setMedicine} label="Prescribed medicine" autoFocus />
          </div>
          {error && <Notice tone="danger">{error}</Notice>}
          {medicine && (
            <DataTable
              columns={OPTION_COLUMNS}
              data={options}
              getRowId={(option) => option.medicineId}
              loading={isLoading}
              loadingText="Looking up…"
              noun="substitutes"
              emptyState={`No approved substitute for ${medicineLabel(medicine)}. Ask the prescriber.`}
            />
          )}
        </div>
      )}
    </FormSection>
  );
}

function MedicinePicker({
  value,
  onChange,
  label,
  autoFocus,
}: {
  value: Medicine | null;
  onChange: (medicine: Medicine | null) => void;
  label: string;
  autoFocus?: boolean;
}) {
  const listId = useId();
  const [term, setTerm] = useState('');
  const { results, isSearching } = useTypeahead<Medicine>(
    term,
    async (text) => (await inventoryApi.searchMedicines(text, { limit: 10 })).data,
    { enabled: !value },
  );

  if (value) {
    return (
      <Field label={label}>
        <div className="flex h-10 items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 text-sm">
          <span className="truncate font-semibold text-foreground">
            {medicineLabel(value)} <span className="text-xs font-normal text-muted-foreground tabular-nums">{value.code}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setTerm('');
            }}
            aria-label={`Clear ${label.toLowerCase()}`}
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </Field>
    );
  }

  return (
    <Field label={label}>
      <span className="relative block">
        <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Name, salt or code…"
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          className={`${inputClass} pl-9`}
        />
        {isSearching && <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />}
        {results.length > 0 && (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-lg"
          >
            {results.map((medicine) => (
              <li key={medicine.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  onClick={() => onChange(medicine)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-foreground">{medicineLabel(medicine)}</span>
                    <span className="block text-[11px] text-muted-foreground tabular-nums">
                      {medicine.code}
                      {medicine.genericName ? ` · ${medicine.genericName}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{showQty(medicine.stockQty, { unitsPerPack: medicine.unitsPerPurchaseUnit, packLabel: medicine.purchaseUnitLabel, unitLabel: medicine.salesUnitLabel })} in stock</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </span>
    </Field>
  );
}

function ApproveModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [prescribed, setPrescribed] = useState<Medicine | null>(null);
  const [substitute, setSubstitute] = useState<Medicine | null>(null);
  const [isBidirectional, setIsBidirectional] = useState(false);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const problem = substitutionProblem({
    prescribedMedicineId: prescribed?.id ?? null,
    substituteMedicineId: substitute?.id ?? null,
  });

  const save = async () => {
    if (problem || !prescribed || !substitute) {
      toast.error(problem ?? 'Pick both medicines.');
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        stockCareApi.createSubstitution({
          prescribedMedicineId: prescribed.id,
          substituteMedicineId: substitute.id,
          isBidirectional,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      { success: 'Substitution approved.', failure: 'Could not approve it.' },
    );
    setIsSaving(false);
    if (saved !== null) onSaved();
  };

  return (
    <Modal
      title="Approve a substitution"
      description="Recorded in your name. Re-approving a withdrawn pair reinstates it."
      icon={Replace}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving || Boolean(problem)} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Approve
          </button>
        </>
      }
      bodyClassName="space-y-5"
    >
      <MedicinePicker value={prescribed} onChange={setPrescribed} label="When this is prescribed" autoFocus />
      <MedicinePicker value={substitute} onChange={setSubstitute} label="This may be given instead" />
      <Toggle label="Also the other way round" on={isBidirectional} onChange={setIsBidirectional} />
      <Field label="Notes" hint="Why this pair is acceptable — the counter reads it.">
        <textarea value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={500} className={textareaClass} />
      </Field>
      {problem && prescribed && substitute && <Notice tone="warning">{problem}</Notice>}
      <Notice tone="muted">
        Approve the exact pair, not the salt: two products with one composition can differ in strength, release or
        excipients.
      </Notice>
    </Modal>
  );
}
