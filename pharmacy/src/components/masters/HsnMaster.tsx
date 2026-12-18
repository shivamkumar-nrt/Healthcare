'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Hash, History, Loader2, Lock, Pencil, Plus, Power, Sparkles } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { financeApi, type TaxRate } from '@/lib/pharmacyApi';
import {
  COMMON_HSN,
  GST_REFORM_DATE,
  HSN_GST_RATES,
  hsnFormProblems,
  hsnPayload,
  hsnRows,
  missingCommonHsn,
  rateLabel,
  type HsnForm,
  type HsnRow,
} from '@/lib/hsnMaster';
import { formatDate, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { permissionHelp } from '@/lib/permissionHelp';
import { Field, FormGrid, Modal, Notice, SelectBox, Toggle, buttonClass, inputClass } from '@/components/ui/form';

/**
 * Masters › HSN & GST: the HSN codes items are filed under, each with the GST
 * it attracts. The item form's HSN dropdown reads this list, and picking an
 * HSN there fills its GST.
 *
 * A rate is dated, never edited: a change is a new rate from a later date, so
 * an invoice already issued keeps the tax it charged. Only the description
 * can be corrected, and an HSN no longer used can be switched off.
 */
export function HsnMasterScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canEdit = hasAccess('CAN_MANAGE_STOCK');
  const [rates, setRates] = useState<TaxRate[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  // A new HSN (null) or a new rate for one already listed.
  const [adding, setAdding] = useState<{ row: HsnRow | null } | null>(null);
  const [describing, setDescribing] = useState<TaxRate | null>(null);
  const [historyOf, setHistoryOf] = useState<HsnRow | null>(null);
  const [showCommon, setShowCommon] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setRates(await financeApi.listTaxRates({ includeInactive: true }));
      setLoadFailed(false);
    } catch {
      setRates([]);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useLoadEffect(load, [load]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return hsnRows(rates).filter(
      (row) =>
        (showInactive || row.current.isActive) &&
        (!needle ||
          row.current.hsnCode.includes(needle) ||
          (row.current.description ?? '').toLowerCase().includes(needle)),
    );
  }, [rates, search, showInactive]);

  const missing = useMemo(() => missingCommonHsn(rates), [rates]);

  const setActive = useCallback(
    async (rate: TaxRate, isActive: boolean) => {
      const done = await toast.run(() => financeApi.updateTaxRate(rate.id, { isActive }), {
        success: `HSN ${rate.hsnCode} ${isActive ? 'switched on' : 'switched off'}.`,
        failure: 'Could not change the HSN.',
      });
      if (done) void load();
    },
    [toast, load],
  );

  const columns = useMemo<ColumnDef<HsnRow>[]>(() => {
    const list: ColumnDef<HsnRow>[] = [
      {
        id: 'hsnCode',
        header: 'HSN',
        meta: { className: 'font-semibold tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.current.hsnCode}
            {!row.current.isActive && (
              <span className="ml-2 text-[11px] uppercase tracking-wide text-muted-foreground">off</span>
            )}
          </>
        ),
      },
      {
        id: 'description',
        header: 'Description',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.current.description ?? '—',
      },
      {
        id: 'rate',
        header: 'GST',
        meta: { align: 'right', className: 'tabular-nums font-medium text-foreground' },
        cell: ({ row: { original: row } }) => rateLabel(row.current),
      },
      {
        id: 'effectiveFrom',
        header: 'From',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDate(row.current.effectiveFrom)}
            {!row.current.isCurrent && <span className="ml-1.5 text-[11px] text-warning-emphasis">starts later</span>}
            {row.history.length > 1 && (
              <span className="ml-1.5 text-[11px]">· {row.history.length - 1} earlier</span>
            )}
          </>
        ),
      },
    ];
    if (canEdit) {
      list.push({
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for HSN ${row.current.hsnCode}`}
            actions={[
              { label: 'Change the GST rate', icon: Plus, onSelect: () => setAdding({ row }) },
              { label: 'Edit description', icon: Pencil, onSelect: () => setDescribing(row.current) },
              {
                label: 'Rate history',
                icon: History,
                onSelect: () => setHistoryOf(row),
                hidden: row.history.length < 2,
              },
              {
                label: row.current.isActive ? 'Switch off' : 'Switch on',
                icon: Power,
                tone: row.current.isActive ? 'danger' : undefined,
                separatorBefore: true,
                title: row.current.isActive ? 'Hidden from the item form; bills already issued are unchanged' : undefined,
                onSelect: () => void setActive(row.current, !row.current.isActive),
              },
            ]}
          />
        ),
      });
    }
    return list;
  }, [canEdit, setActive]);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <Hash className="w-5 h-5 text-info" />
            HSN &amp; GST
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Every HSN your items are billed under, with its GST. Picking an HSN on an item fills its GST from here.
          </p>
        </div>
        {canEdit ? (
          <button onClick={() => setAdding({ row: null })} className={buttonClass.primary}>
            <Plus className="w-4 h-4" />
            Add an HSN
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
          {permissionHelp('change the HSN list', currentUser?.role, ['tenant:pharmacy.inventory:stock'])}
        </PermissionNote>
      )}

      <p className="text-xs text-muted-foreground">
        A rate change is added as a new rate from its start date — bills already issued keep the GST they charged.
      </p>

      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search HSN or description…"
        filters={
          <>
            <Toggle label="Show switched off" on={showInactive} onChange={setShowInactive} />
            {canEdit && !isLoading && !loadFailed && rates.length > 0 && !showCommon && missing.length > 0 && (
              <button onClick={() => setShowCommon(true)} className="text-xs font-semibold text-info hover:underline">
                + Add common HSNs
              </button>
            )}
          </>
        }
        isFiltered={search.trim() !== '' || showInactive}
        onReset={() => {
          setSearch('');
          setShowInactive(false);
        }}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {canEdit && !isLoading && !loadFailed && missing.length > 0 && (rates.length === 0 || showCommon) && (
        <CommonHsn
          key={missing.length}
          onAdded={async () => {
            setShowCommon(false);
            await load();
          }}
          onClose={rates.length > 0 ? () => setShowCommon(false) : undefined}
          missing={missing}
        />
      )}

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.current.hsnCode}
        loading={isLoading}
        noun="HSN codes"
        persistKey="masters.hsn"
        emptyState={
          loadFailed ? (
            <span className="text-danger-emphasis inline-flex flex-wrap items-center gap-2">
              Could not load the HSN list.
              <button onClick={() => void load()} className="underline font-semibold">
                Try again
              </button>
            </span>
          ) : rates.length === 0 && canEdit ? (
            'Nothing here yet — tick the common ones above, or use Add an HSN.'
          ) : (
            'No HSN matches.'
          )
        }
      />

      {adding && (
        <HsnFormModal
          row={adding.row}
          rates={rates}
          onClose={() => setAdding(null)}
          onSaved={async () => {
            setAdding(null);
            await load();
          }}
        />
      )}

      {describing && (
        <DescriptionModal
          rate={describing}
          onClose={() => setDescribing(null)}
          onSaved={async () => {
            setDescribing(null);
            await load();
          }}
        />
      )}

      {historyOf && (
        <Modal
          title={`HSN ${historyOf.current.hsnCode} — rate history`}
          description="Each rate applies to bills from its date until the next one starts."
          icon={History}
          onClose={() => setHistoryOf(null)}
          footer={
            <button onClick={() => setHistoryOf(null)} className={buttonClass.secondary}>
              Close
            </button>
          }
        >
          <ul className="divide-y divide-border text-sm">
            {historyOf.history.map((rate) => (
              <li key={rate.id} className="flex items-center justify-between py-2">
                <span className="tabular-nums text-muted-foreground">From {formatDate(rate.effectiveFrom)}</span>
                <span className="font-medium tabular-nums text-foreground">
                  {rateLabel(rate)}
                  {rate.isCurrent && <span className="ml-2 text-[11px] text-success-emphasis">today</span>}
                </span>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </div>
  );
}

/** The common pharmacy HSNs, each with its GST, ticked and added in one go. */
function CommonHsn({
  missing,
  onAdded,
  onClose,
}: {
  missing: typeof COMMON_HSN;
  onAdded: () => Promise<void>;
  onClose?: () => void;
}) {
  const toast = useToast();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(missing.map((row) => row.code)));
  const [rates, setRates] = useState<Record<string, string>>(() =>
    Object.fromEntries(missing.map((row) => [row.code, String(row.ratePercent)])),
  );
  const [isSaving, setIsSaving] = useState(false);

  const flip = (code: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });

  const addPicked = async () => {
    setIsSaving(true);
    let added = 0;
    const failed: string[] = [];
    for (const row of missing.filter((entry) => picked.has(entry.code))) {
      try {
        await financeApi.createTaxRate({
          hsnCode: row.code,
          description: row.description,
          ratePercent: Number(rates[row.code]),
          effectiveFrom: GST_REFORM_DATE,
        });
        added += 1;
      } catch {
        failed.push(row.code);
      }
    }
    setIsSaving(false);
    if (added) toast.success(`${added} HSN ${added === 1 ? 'code' : 'codes'} added.`);
    if (failed.length) toast.error(`Could not add ${failed.join(', ')}.`);
    await onAdded();
  };

  return (
    <section className="rounded-xl border border-info/30 bg-info/5 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Sparkles className="w-4 h-4 text-info" />
            Start with the common pharmacy HSNs
          </h2>
          <p className="text-xs text-muted-foreground">
            GST filled as in force from {formatDate(GST_REFORM_DATE)}. Check them with your CA, change any rate, then
            add the ticked ones.
          </p>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
            Close
          </button>
        )}
      </div>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {missing.map((row) => {
          const on = picked.has(row.code);
          return (
            <li
              key={row.code}
              className={`flex items-center gap-3 rounded-lg border px-3 py-1.5 ${
                on ? 'border-primary/40 bg-card' : 'border-border bg-card/60'
              }`}
            >
              <button
                type="button"
                onClick={() => flip(row.code)}
                aria-pressed={on}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border'
                  }`}
                >
                  {on && <Check className="h-3 w-3" />}
                </span>
                <span className="font-semibold tabular-nums text-foreground">{row.code}</span>
                <span className="truncate text-xs text-muted-foreground" title={row.description}>
                  {row.description}
                </span>
              </button>
              <div className="w-20 shrink-0">
                <SelectBox
                  compact
                  aria-label={`GST for ${row.code}`}
                  value={rates[row.code]}
                  onChange={(value) => setRates((current) => ({ ...current, [row.code]: value }))}
                >
                  {HSN_GST_RATES.map((rate) => (
                    <option key={rate} value={String(rate)}>
                      {rate}%
                    </option>
                  ))}
                </SelectBox>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-3">
        <button onClick={addPicked} disabled={isSaving || picked.size === 0} className={buttonClass.primary}>
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Add {picked.size} selected
        </button>
        <button
          type="button"
          onClick={() => setPicked(picked.size === missing.length ? new Set() : new Set(missing.map((row) => row.code)))}
          className="text-xs text-info hover:underline"
        >
          {picked.size === missing.length ? 'Clear all' : 'Select all'}
        </button>
      </div>
    </section>
  );
}

/**
 * A new HSN, or (with `row`) a new GST rate for one already listed. Also
 * opened from the item form's HSN dropdown, to add one without leaving it.
 */
export function HsnFormModal({
  row,
  rates,
  onClose,
  onSaved,
}: {
  row: HsnRow | null;
  rates: ReadonlyArray<Pick<TaxRate, 'hsnCode' | 'effectiveFrom'>>;
  onClose: () => void;
  onSaved: (saved: TaxRate) => Promise<void> | void;
}) {
  const toast = useToast();
  const [form, setForm] = useState<HsnForm>(() => ({
    hsnCode: row?.current.hsnCode ?? '',
    description: row?.current.description ?? '',
    ratePercent: row ? String(row.current.ratePercent) : '5',
    cessPercent: row && row.current.cessPercent > 0 ? String(row.current.cessPercent) : '',
    isExempt: row?.current.isExempt ?? false,
    effectiveFrom: todayIso(),
  }));
  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const problems = hsnFormProblems(form, rates);
  const errorFor = (key: keyof HsnForm) => (showErrors ? problems[key] : undefined);
  const set = <K extends keyof HsnForm>(key: K, value: HsnForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const known = !row && rates.some((rate) => rate.hsnCode === form.hsnCode.trim());

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (Object.keys(problems).length > 0) {
      setShowErrors(true);
      return;
    }
    setIsSaving(true);
    const saved = await toast.run(() => financeApi.createTaxRate(hsnPayload(form)), {
      success: row ? `HSN ${form.hsnCode} — new rate saved.` : `HSN ${form.hsnCode.trim()} added.`,
      failure: 'Could not save the HSN.',
    });
    setIsSaving(false);
    if (saved) await onSaved(saved);
  };

  return (
    <Modal
      title={row ? `Change GST for HSN ${row.current.hsnCode}` : 'Add an HSN'}
      description={
        row
          ? `Now ${rateLabel(row.current)}. The new rate applies to bills from its start date; earlier bills keep the old one.`
          : 'The HSN and the GST it attracts. Items filed under it take this GST.'
      }
      icon={Hash}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="hsn-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save
          </button>
        </>
      }
    >
      <form id="hsn-form" onSubmit={submit} noValidate className="space-y-4">
        <FormGrid columns={2}>
          <Field label="HSN" required error={errorFor('hsnCode')} hint="4, 6 or 8 digits, as on the supplier bill.">
            <input
              value={form.hsnCode}
              onChange={(event) => set('hsnCode', event.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              maxLength={8}
              disabled={Boolean(row)}
              autoFocus={!row}
              placeholder="3004"
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Starts from" required error={errorFor('effectiveFrom')}>
            <input
              type="date"
              value={form.effectiveFrom}
              onChange={(event) => set('effectiveFrom', event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Description" span={2}>
            <input
              value={form.description}
              onChange={(event) => set('description', event.target.value)}
              disabled={Boolean(row)}
              placeholder="e.g. Medicaments in measured doses"
              className={inputClass}
            />
          </Field>
          <Field label="GST" required error={errorFor('ratePercent')}>
            <SelectBox value={form.ratePercent} onChange={(value) => set('ratePercent', value)} disabled={form.isExempt}>
              {HSN_GST_RATES.map((rate) => (
                <option key={rate} value={String(rate)}>
                  {rate}%
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Cess %" error={errorFor('cessPercent')} hint="Leave empty when none.">
            <input
              value={form.cessPercent}
              onChange={(event) => set('cessPercent', event.target.value)}
              inputMode="decimal"
              placeholder="0"
              disabled={form.isExempt}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>
        <Toggle label="Exempt from GST" on={form.isExempt} onChange={(next) => set('isExempt', next)} />
        {known && (
          <Notice tone="warning">
            HSN {form.hsnCode.trim()} is already listed — this adds a new rate for it from the date above.
          </Notice>
        )}
      </form>
    </Modal>
  );
}

/** Correct an HSN's description; the rate itself is never edited. */
function DescriptionModal({
  rate,
  onClose,
  onSaved,
}: {
  rate: TaxRate;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [description, setDescription] = useState(rate.description ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const saved = await toast.run(() => financeApi.updateTaxRate(rate.id, { description: description.trim() }), {
      success: `HSN ${rate.hsnCode} saved.`,
      failure: 'Could not save the description.',
    });
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={`Edit HSN ${rate.hsnCode}`}
      description="Only the description changes here. To change the GST, use Change the GST rate."
      icon={Pencil}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="hsn-description-form" disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            Save
          </button>
        </>
      }
    >
      <form id="hsn-description-form" onSubmit={submit} noValidate>
        <Field label="Description">
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            autoFocus
            className={inputClass}
          />
        </Field>
      </form>
    </Modal>
  );
}
