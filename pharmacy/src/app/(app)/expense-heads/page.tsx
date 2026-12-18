'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Plus, ReceiptText, Search, Sparkles, Trash2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { expenseHeadsApi, type LedgerAccount } from '@/lib/pharmacyApi';
import {
  BUDGET_PERIODS,
  budgetProblem,
  budgetText,
  EXPENSE_GROUPS,
  EXPENSE_KIND,
  missingExpenseHeads,
  splitExpenseHeads,
  type ExpenseGroup,
} from '@/lib/locationMasters';
import { money } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  Affix,
  Field,
  Modal,
  Segmented,
  SelectBox,
  Toggle,
  buttonClass,
  inputClass,
} from '@/components/ui/form';

/**
 * Expense masters — the heads an expense voucher is booked to.
 *
 * Each one is a ledger under Direct or Indirect Expenses, which is what the
 * Expenses screen already debits. The screen speaks plainly — "Running costs"
 * and "Stock buying costs" — and keeps the bookkeeping fields (opening
 * balance, side, code) under More options for whoever keeps the books.
 */
export default function ExpenseHeadsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const canRead = hasAccess('CAN_VIEW_ACCOUNTING');
  const canEdit = hasAccess('CAN_RECORD_PAYMENTS');
  const toast = useToast();

  const [rows, setRows] = useState<LedgerAccount[]>([]);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<LedgerAccount | null>(null);
  const [adding, setAdding] = useState(false);
  const [showCommon, setShowCommon] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) return;
    setIsLoading(true);
    const lists = await Promise.all(
      EXPENSE_GROUPS.map((group) =>
        expenseHeadsApi.list(group, {
          search: search.trim() || undefined,
          includeInactive: showInactive,
        }),
      ),
    );
    setRows(lists.flat());
    setIsLoading(false);
  }, [canRead, search, showInactive]);

  useDebouncedLoadEffect(load, [load], 250);

  // The server refuses a head anything has been posted to; deactivate that instead.
  const remove = async (row: LedgerAccount) => {
    if (!window.confirm(`Delete ${row.name}? This cannot be undone.`)) return;
    const done = await toast.run(() => expenseHeadsApi.remove(row.id), {
      success: `${row.name} deleted.`,
      failure: 'Could not delete the expense head.',
    });
    if (done !== null) void load();
  };

  const split = useMemo(() => splitExpenseHeads(rows), [rows]);
  const ownCount = split.own.reduce((sum, part) => sum + part.rows.length, 0);
  const missing = missingExpenseHeads(rows);
  const offerCommon = canEdit && !isLoading && !search.trim() && missing.length > 0;

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see expense heads', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <ReceiptText className="w-5 h-5 text-info" />
            Expense Masters
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            What the pharmacy spends on — rent, salaries, electricity. Pick one of
            these when you record an expense.
          </p>
        </div>
        {canEdit ? (
          <button onClick={() => setAdding(true)} className={buttonClass.primary}>
            <Plus className="w-4 h-4" />
            Add an expense head
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Read only
          </span>
        )}
      </header>

      {!canEdit && (
        <PermissionNote>
          {permissionHelp('add or change expense heads', currentUser?.role, [
            'tenant:pharmacy.billing:payment',
          ])}
        </PermissionNote>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-md flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search expense heads"
            aria-label="Search expense heads"
            className={`${inputClass} pl-9`}
          />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(event) => setShowInactive(event.target.checked)}
          />
          Show inactive
        </label>
        {offerCommon && ownCount > 0 && !showCommon && (
          <button onClick={() => setShowCommon(true)} className="text-xs font-semibold text-info hover:underline">
            + Add common expense heads
          </button>
        )}
      </div>

      {offerCommon && (ownCount === 0 || showCommon) && (
        <CommonHeads
          key={rows.length}
          missing={missing}
          onClose={ownCount > 0 ? () => setShowCommon(false) : undefined}
          onAdded={async () => {
            setShowCommon(false);
            await load();
          }}
        />
      )}

      {isLoading ? (
        <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </p>
      ) : (
        <>
          {split.own.map(({ group, rows: groupRows }) => (
            <section key={group} className="bg-card border border-border rounded-xl overflow-hidden">
              <header className="border-b border-border bg-muted/30 px-4 py-2">
                <h2 className="text-xs font-bold text-foreground">
                  {EXPENSE_KIND[group].title}{' '}
                  <span className="font-normal text-muted-foreground">· {EXPENSE_KIND[group].hint}</span>
                </h2>
              </header>
              {groupRows.length === 0 ? (
                <p className="px-4 py-3 text-xs text-muted-foreground">None yet.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {groupRows.map((row) => (
                    <HeadRow key={row.id} row={row} canEdit={canEdit} onEdit={setEditing} onDelete={remove} />
                  ))}
                </ul>
              )}
            </section>
          ))}

          {split.builtIn.length > 0 && (
            <details className="bg-card border border-border rounded-xl overflow-hidden">
              <summary className="cursor-pointer select-none px-4 py-2.5 text-xs font-bold text-foreground">
                Built-in heads · {split.builtIn.length}{' '}
                <span className="font-normal text-muted-foreground">
                  — used by the system for discounts, round-off, write-offs and freight. Rename only.
                </span>
              </summary>
              <ul className="divide-y divide-border border-t border-border">
                {split.builtIn.map((row) => (
                  <HeadRow key={row.id} row={row} canEdit={canEdit} onEdit={setEditing} onDelete={remove} />
                ))}
              </ul>
            </details>
          )}
        </>
      )}

      {(adding || editing) && (
        <ExpenseHeadForm
          record={editing}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSaved={async () => {
            setAdding(false);
            setEditing(null);
            await load();
          }}
        />
      )}
    </div>
  );
}

function HeadRow({
  row,
  canEdit,
  onEdit,
  onDelete,
}: {
  row: LedgerAccount;
  canEdit: boolean;
  onEdit: (row: LedgerAccount) => void;
  onDelete: (row: LedgerAccount) => void;
}) {
  const budget = budgetText(row.budgetAmount, row.budgetPeriod, money);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
      <span className="min-w-[10rem] flex-1 text-sm font-medium text-foreground">
        {row.name}
        {row.code && <span className="ml-2 text-xs font-normal text-muted-foreground">{row.code}</span>}
        {!row.isActive && (
          <span className="ml-2 rounded-sm bg-muted px-1.5 text-[11px] font-normal text-muted-foreground">
            Inactive
          </span>
        )}
      </span>
      {budget && <span className="text-xs tabular-nums text-muted-foreground">Budget {budget}</span>}
      {canEdit && (
        <span className="whitespace-nowrap">
          <button
            onClick={() => onEdit(row)}
            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
            title="Edit"
            aria-label={`Edit ${row.name}`}
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          {!row.isSystem && (
            <button
              onClick={() => onDelete(row)}
              className="p-1.5 rounded-lg hover:bg-muted text-danger-emphasis"
              title="Delete — only when nothing has been posted to it"
              aria-label={`Delete ${row.name}`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </span>
      )}
    </li>
  );
}

/** The usual heads, ticked and added in one go. */
function CommonHeads({
  missing,
  onAdded,
  onClose,
}: {
  missing: ReturnType<typeof missingExpenseHeads>;
  onAdded: () => Promise<void>;
  onClose?: () => void;
}) {
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(missing.filter((head) => head.preselected).map((head) => head.name)),
  );
  const [isSaving, setIsSaving] = useState(false);

  const flip = (name: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  const addPicked = async () => {
    setIsSaving(true);
    let added = 0;
    const failed: string[] = [];
    // The server's reason (a plan or permission refusal is the same for every
    // head), so the toast says why, not just what.
    let reason = '';
    // One at a time: each is its own ledger, so one refusal leaves the rest.
    for (const head of missing.filter((entry) => picked.has(entry.name))) {
      try {
        await expenseHeadsApi.create({
          name: head.name,
          group: head.group,
          openingBalance: 0,
          openingBalanceType: 'Dr',
          isActive: true,
        });
        added += 1;
      } catch (error) {
        failed.push(head.name);
        if (!reason && error instanceof Error) reason = error.message;
      }
    }
    setIsSaving(false);
    if (added) toast.success(`${added} expense head${added === 1 ? '' : 's'} added.`);
    if (failed.length) toast.error(`Could not add ${failed.join(', ')}.${reason ? ` ${reason}` : ''}`);
    await onAdded();
  };

  return (
    <section className="rounded-xl border border-info/30 bg-info/5 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Sparkles className="w-4 h-4 text-info" />
            Start with common expense heads
          </h2>
          <p className="text-xs text-muted-foreground">
            Tick the ones you pay for and add them in one go. You can rename or delete any later.
          </p>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
            Close
          </button>
        )}
      </div>
      {EXPENSE_GROUPS.map((group) => {
        const heads = missing.filter((head) => head.group === group);
        if (heads.length === 0) return null;
        return (
          <div key={group} className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {EXPENSE_KIND[group].title}
            </p>
            <div className="flex flex-wrap gap-2">
              {heads.map(({ name }) => {
                const on = picked.has(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => flip(name)}
                    aria-pressed={on}
                    className={`inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium transition-colors ${
                      on
                        ? 'border-primary/40 bg-primary/10 text-primary'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {on ? '✓ ' : ''}
                    {name}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <button onClick={addPicked} disabled={isSaving || picked.size === 0} className={buttonClass.primary}>
        {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
        Add {picked.size} selected
      </button>
    </section>
  );
}

function ExpenseHeadForm({
  record,
  onClose,
  onSaved,
}: {
  record: LedgerAccount | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(record?.name ?? '');
  const [code, setCode] = useState(record?.code ?? '');
  const [group, setGroup] = useState<ExpenseGroup>(
    (record?.group as ExpenseGroup | undefined) ?? 'Indirect Expenses',
  );
  const [opening, setOpening] = useState(record?.openingBalance ? String(record.openingBalance) : '');
  const [openingType, setOpeningType] = useState<'Dr' | 'Cr'>(record?.openingBalanceType ?? 'Dr');
  const [budget, setBudget] = useState(record?.budgetAmount ? String(record.budgetAmount) : '');
  const [period, setPeriod] = useState<string>(record?.budgetPeriod ?? 'Monthly');
  const [notes, setNotes] = useState(record?.notes ?? '');
  const [isActive, setIsActive] = useState(record?.isActive ?? true);
  const [isSaving, setIsSaving] = useState(false);
  const isSystem = record?.isSystem === true;
  const perLabel = period === 'Quarterly' ? 'quarter' : period === 'Yearly' ? 'year' : 'month';

  const save = async () => {
    const openingValue = opening.trim() === '' ? 0 : Number(opening);
    const problem =
      (!name.trim() ? 'Give the expense head a name.' : null) ??
      (!Number.isFinite(openingValue) || openingValue < 0
        ? 'The opening balance must be an amount, not negative — pick Dr or Cr for its side.'
        : null) ??
      budgetProblem(budget, period);
    if (problem) {
      toast.error(problem);
      return;
    }
    // The API takes the whole ledger on an edit as well, so name and group are
    // always sent.
    const body: Record<string, unknown> = {
      name: name.trim(),
      group,
      openingBalance: openingValue,
      openingBalanceType: openingType,
      isActive,
      ...(code.trim() ? { code: code.trim() } : {}),
      ...(budget.trim() ? { budgetAmount: Number(budget), budgetPeriod: period } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    setIsSaving(true);
    const saved = await toast.run(
      () => (record ? expenseHeadsApi.update(record.id, body) : expenseHeadsApi.create(body)),
      { success: record ? 'Saved.' : `${name.trim()} added.`, failure: 'Could not save.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={record ? `Edit ${record.name}` : 'Add an expense head'}
      description={
        isSystem
          ? 'A built-in head the system posts to. You can rename it; its kind stays as it is.'
          : 'Something the pharmacy spends money on. Pick it when you record an expense.'
      }
      icon={ReceiptText}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name" required>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoFocus
            placeholder="Electricity"
            className={inputClass}
          />
        </Field>

        {!isSystem && (
          <Field label="What kind of cost?" hint={EXPENSE_KIND[group].hint}>
            <Segmented
              ariaLabel="What kind of cost"
              value={group}
              onChange={setGroup}
              options={EXPENSE_GROUPS.map((option) => ({ value: option, label: EXPENSE_KIND[option].title }))}
            />
          </Field>
        )}

        <Field label={`Budget per ${perLabel}`} hint="Optional — a spending limit you want to keep to. Shown in the list.">
          <Affix prefix="₹">
            <input
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              inputMode="decimal"
              placeholder="Optional"
              className={`${inputClass} pl-8`}
            />
          </Affix>
        </Field>

        <details className="rounded-xl border border-border bg-muted/20 px-4 py-2 [&[open]]:pb-4">
          <summary className="cursor-pointer select-none py-1 text-[13px] font-semibold text-foreground">
            More options <span className="font-normal text-muted-foreground">· for your accountant</span>
          </summary>
          <div className="mt-3 space-y-5">
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
              <Field label="Budget period">
                <SelectBox value={period} onChange={setPeriod}>
                  {BUDGET_PERIODS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </SelectBox>
              </Field>
              <Field label="Short code">
                <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="Optional" className={inputClass} />
              </Field>
            </div>
            <div className="grid grid-cols-[1fr_7rem] gap-x-3">
              <Field label="Opening balance" hint="Only when moving from another system mid-year.">
                <Affix prefix="₹">
                  <input value={opening} onChange={(event) => setOpening(event.target.value)} inputMode="decimal" placeholder="0" className={`${inputClass} pl-8`} />
                </Affix>
              </Field>
              <Field label="Side">
                <SelectBox value={openingType} onChange={(value) => setOpeningType(value as 'Dr' | 'Cr')}>
                  <option value="Dr">Dr (usual)</option>
                  <option value="Cr">Cr</option>
                </SelectBox>
              </Field>
            </div>
            <Field label="Notes">
              <input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" className={inputClass} />
            </Field>
            {record && (
              <div className="flex flex-wrap items-center gap-3">
                <Toggle label="Active" on={isActive} onChange={setIsActive} />
                <span className="text-xs text-muted-foreground">Switch off to stop new expenses using it.</span>
              </div>
            )}
          </div>
        </details>
      </div>
    </Modal>
  );
}
