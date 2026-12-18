'use client';

import React, { useCallback, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Plus, Search, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  INTERACTION_SEVERITIES,
  buildInteractionPayload,
  drugInteractionsApi,
  type DrugInteraction,
  type InteractionSeverity,
} from '@/lib/drugInteractions';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { Field, Modal, Notice, SelectBox, Toggle, buttonClass, inputClass } from '@/components/ui/form';

const SEVERITY_TONE: Record<InteractionSeverity, string> = {
  Major: 'bg-danger/15 text-danger-emphasis border-danger/40',
  Moderate: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Minor: 'bg-muted text-muted-foreground border-border',
};

/**
 * Drug interactions — the pairs of ingredients the counter warns about.
 *
 * The clinic's own list, kept by the pharmacist. A bill whose medicines contain
 * both ingredients of a pair shows the warning at the counter; a Major one asks
 * for a confirmation before the bill is completed. Nothing is refused.
 */
export default function DrugInteractionsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const canRead = hasAccess('CAN_MANAGE_STOCK') || hasAccess('CAN_CREATE_POS_BILL');
  const canEdit = hasAccess('CAN_MANAGE_STOCK');
  const toast = useToast();

  const [rows, setRows] = useState<DrugInteraction[]>([]);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<DrugInteraction | null>(null);
  const [adding, setAdding] = useState(false);
  const [isLoadingStarter, setIsLoadingStarter] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) return;
    setIsLoading(true);
    const list = await drugInteractionsApi
      .list({ search: search.trim() || undefined, includeInactive: showInactive })
      .catch(() => null);
    setRows(list ?? []);
    setIsLoading(false);
  }, [canRead, search, showInactive]);

  useDebouncedLoadEffect(load, [load], 250);

  const remove = async (row: DrugInteraction) => {
    if (!window.confirm(`Remove ${row.ingredientA} + ${row.ingredientB}? The counter will stop warning about it.`)) {
      return;
    }
    const done = await toast.run(() => drugInteractionsApi.remove(row.id), {
      success: 'Interaction removed.',
      failure: 'Could not remove the interaction.',
    });
    if (done !== null) void load();
  };

  const loadStarter = async () => {
    setIsLoadingStarter(true);
    const result = await toast.run(() => drugInteractionsApi.loadStarterList(), {
      success: (done) =>
        done.added
          ? `${done.added} interaction${done.added === 1 ? '' : 's'} added. Please review them.`
          : 'Every pair on the starter list is already here.',
      failure: 'Could not load the starter list.',
    });
    setIsLoadingStarter(false);
    if (result) void load();
  };

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('see drug interactions', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-danger" />
            Drug Interactions
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pairs of ingredients the counter warns about when they are billed together. Advice for the pharmacist —
            nothing is refused.
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap gap-2">
            <button onClick={loadStarter} disabled={isLoadingStarter} className={buttonClass.secondary}>
              {isLoadingStarter ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Load starter list
            </button>
            <button onClick={() => setAdding(true)} className={buttonClass.primary}>
              <Plus className="w-4 h-4" />
              Add an interaction
            </button>
          </div>
        ) : (
          <span className="text-[11px] text-muted-foreground flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            Read only
          </span>
        )}
      </header>

      {canEdit && (
        <Notice tone="info">
          The starter list is a short set of widely documented interactions to begin with. Review it with your
          pharmacist and add what your shelf needs; it is not a complete clinical reference.
        </Notice>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-md flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by ingredient"
            aria-label="Search by ingredient"
            className={`${inputClass} pl-9`}
          />
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} />
          Show inactive
        </label>
      </div>

      {isLoading ? (
        <p className="p-6 text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading…
        </p>
      ) : rows.length === 0 ? (
        <section className="bg-card border border-border rounded-xl px-4 py-6 text-sm text-muted-foreground">
          {search.trim()
            ? 'No interaction mentions that ingredient.'
            : 'No interactions yet. Add one, or load the starter list to begin.'}
        </section>
      ) : (
        <section className="bg-card border border-border rounded-xl overflow-hidden">
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5">
                <span
                  className={`mt-0.5 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${SEVERITY_TONE[row.severity]}`}
                >
                  {row.severity}
                </span>
                <span className="min-w-48 flex-1">
                  <span className="block text-sm font-medium text-foreground capitalize">
                    {row.ingredientA} + {row.ingredientB}
                    {!row.isActive && (
                      <span className="ml-2 rounded-sm bg-muted px-1.5 text-[11px] font-normal normal-case text-muted-foreground">
                        Inactive
                      </span>
                    )}
                    {row.source === 'starter' && (
                      <span className="ml-2 text-[11px] font-normal normal-case text-muted-foreground">starter list</span>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {row.effect}
                    {row.advice ? ` ${row.advice}` : ''}
                  </span>
                </span>
                {canEdit && (
                  <span className="whitespace-nowrap">
                    <button
                      onClick={() => setEditing(row)}
                      className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
                      title="Edit"
                      aria-label={`Edit ${row.ingredientA} + ${row.ingredientB}`}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => remove(row)}
                      className="p-1.5 rounded-lg hover:bg-muted text-danger-emphasis"
                      title="Remove"
                      aria-label={`Remove ${row.ingredientA} + ${row.ingredientB}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(adding || editing) && (
        <InteractionForm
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

function InteractionForm({
  record,
  onClose,
  onSaved,
}: {
  record: DrugInteraction | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    ingredientA: record?.ingredientA ?? '',
    ingredientB: record?.ingredientB ?? '',
    severity: (record?.severity ?? 'Major') as InteractionSeverity,
    effect: record?.effect ?? '',
    advice: record?.advice ?? '',
    isActive: record?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Partial<Record<'ingredientA' | 'ingredientB' | 'effect', string>>>({});
  const [isSaving, setIsSaving] = useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setErrors({});
    setForm((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    const built = buildInteractionPayload(form);
    if (!built.ok) {
      setErrors({ [built.field]: built.error });
      return;
    }
    setIsSaving(true);
    try {
      if (record) await drugInteractionsApi.update(record.id, built.payload);
      else await drugInteractionsApi.create(built.payload);
      toast.success(record ? 'Saved.' : 'Interaction added.');
      await onSaved();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not save.';
      // The server refuses a pair already on the list; show it on the pair.
      if (/already in the list|two different/i.test(message)) setErrors({ ingredientB: message });
      else toast.error(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={record ? 'Edit interaction' : 'Add an interaction'}
      description="Two ingredients as they are written in a generic name or composition, e.g. isotretinoin and doxycycline."
      icon={ShieldAlert}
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
        <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
          <Field label="First ingredient" required error={errors.ingredientA}>
            <input
              value={form.ingredientA}
              onChange={(event) => set('ingredientA', event.target.value)}
              autoFocus
              placeholder="isotretinoin"
              className={inputClass}
            />
          </Field>
          <Field label="Second ingredient" required error={errors.ingredientB}>
            <input
              value={form.ingredientB}
              onChange={(event) => set('ingredientB', event.target.value)}
              placeholder="doxycycline"
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Severity" hint="Major asks for a confirmation before the bill is completed.">
          <SelectBox value={form.severity} onChange={(value) => set('severity', value as InteractionSeverity)}>
            {INTERACTION_SEVERITIES.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </SelectBox>
        </Field>
        <Field label="What it does" required error={errors.effect}>
          <input
            value={form.effect}
            onChange={(event) => set('effect', event.target.value)}
            placeholder="Raised intracranial pressure."
            maxLength={500}
            className={inputClass}
          />
        </Field>
        <Field label="Advice for the counter">
          <input
            value={form.advice}
            onChange={(event) => set('advice', event.target.value)}
            placeholder="Avoid together; check with the prescriber."
            maxLength={500}
            className={inputClass}
          />
        </Field>
        {record && <Toggle label="Active" on={form.isActive} onChange={(next) => set('isActive', next)} />}
      </div>
    </Modal>
  );
}
