'use client';

import React, { useEffect, useState } from 'react';
import { Check, Combine, Layers, Loader2, Pencil, Trash2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { mastersApi, type MasterRecord, type UnitMeasure } from '@/lib/pharmacyApi';
import {
  isPackUnit,
  packBaseChoices,
  packSentence,
  retireRefusal,
  unitConversionProblem,
  unitInBasic,
} from '@/lib/masters';
import { count } from '@/lib/format';
import {
  Field,
  Modal,
  Notice,
  Segmented,
  SelectBox,
  buttonClass,
  inputClass,
} from '@/components/ui/form';

/**
 * Units & Conversions, split the way a counter thinks about them: the packs
 * the clinic buys and sells in ("1 Strip = 10 Tablet"), and the basic units
 * everything is finally counted in (tablet, ml, gm).
 */

const MEASURE_LABEL: Record<UnitMeasure, string> = {
  count: 'Counted one by one',
  volume: 'Volume (ml)',
  weight: 'Weight (gm)',
};

const MEASURE_OPTIONS: ReadonlyArray<{ value: UnitMeasure; label: string }> = [
  { value: 'count', label: 'Pieces' },
  { value: 'volume', label: 'Volume (ml)' },
  { value: 'weight', label: 'Weight (gm)' },
];

export interface RowActions {
  canEdit: boolean;
  onEdit: (row: MasterRecord) => void;
  onMerge: (row: MasterRecord) => void;
  onDelete: (row: MasterRecord) => void;
}

export function Actions({ row, canEdit, onEdit, onMerge, onDelete }: RowActions & { row: MasterRecord }) {
  if (!canEdit) return null;
  return (
    <span className="whitespace-nowrap">
      <button
        onClick={() => onEdit(row)}
        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
        title="Rename or edit"
        aria-label={`Edit ${row.name}`}
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => onMerge(row)}
        className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground"
        title="Merge into another unit"
        aria-label={`Merge ${row.name}`}
      >
        <Combine className="w-3.5 h-3.5" />
      </button>
      {!row.isSystem && (
        <button
          onClick={() => onDelete(row)}
          className="p-1.5 rounded-lg hover:bg-muted text-danger-emphasis"
          title="Delete — only when nothing uses it"
          aria-label={`Delete ${row.name}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </span>
  );
}

function SectionHeading({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="border-b border-border bg-muted/30 px-4 py-2">
      <h2 className="text-xs font-bold text-foreground">{title}</h2>
      <p className="text-[11px] text-muted-foreground">{hint}</p>
    </div>
  );
}

/** The two lists: packs first, since those are what people add. */
export function UnitsList({ rows, ...actions }: RowActions & { rows: MasterRecord[] }) {
  const packs = rows.filter(isPackUnit);
  const basics = rows.filter((row) => !isPackUnit(row));

  return (
    <div className="divide-y divide-border">
      <section>
        <SectionHeading
          title={`Packs · ${packs.length}`}
          hint="What you buy and sell in. Each one says how many basic units it holds."
        />
        {packs.length === 0 ? (
          <p className="px-4 py-3 text-xs text-muted-foreground">
            No packs yet. Add Strip, Box or Bottle and say what each holds — for
            example 1 Strip = 10 Tablet.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {packs.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                <span className="min-w-[8rem] font-medium text-foreground">
                  {row.name}
                  {row.code && <span className="ml-2 text-xs text-muted-foreground">{row.code}</span>}
                </span>
                <span className="flex-1 text-sm text-foreground">{packSentence(row, rows)}</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {count(row.itemCount)} item{row.itemCount === 1 ? '' : 's'}
                </span>
                <Actions row={row} {...actions} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionHeading
          title={`Basic units · ${basics.length}`}
          hint="What stock is finally counted in. The built-in ones come with the module."
        />
        <ul className="divide-y divide-border">
          {basics.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
              <span className="min-w-[8rem] font-medium text-foreground">
                {row.name}
                {row.isSystem && (
                  <span className="ml-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                    built in
                  </span>
                )}
              </span>
              <span className="flex-1 text-sm text-muted-foreground">
                {MEASURE_LABEL[row.unitMeasure ?? 'count']}
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {count(row.itemCount)} item{row.itemCount === 1 ? '' : 's'}
              </span>
              <Actions row={row} {...actions} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * Add or edit one unit. A pack is written as the sentence it means —
 * "1 Strip = 10 Tablet" — and takes its measure from what it holds, so
 * nobody has to know that a strip "measures count".
 */
export function UnitForm({
  record,
  onClose,
  onSaved,
}: {
  record: MasterRecord | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'pack' | 'basic'>(
    record && !isPackUnit(record) ? 'basic' : 'pack',
  );
  const [name, setName] = useState(record?.name ?? '');
  const [code, setCode] = useState(record?.code ?? '');
  const [baseUnitId, setBaseUnitId] = useState(record?.baseUnitId ?? '');
  const [factor, setFactor] = useState(record?.factorToBase ? String(Number(record.factorToBase)) : '');
  const [measure, setMeasure] = useState<UnitMeasure>(record?.unitMeasure ?? 'count');
  const [units, setUnits] = useState<MasterRecord[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Safe read: a picker that cannot load leaves "basic unit" still saveable.
    void mastersApi.list('unit', { limit: 200 }).then((page) => {
      if (!cancelled) setUnits(page.rows);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isSystem = record?.isSystem === true;
  const choices = packBaseChoices(record?.id ?? null, units);
  const base = units.find((unit) => unit.id === baseUnitId) ?? null;
  const basic = base && isPackUnit(base) ? unitInBasic(base, units) : null;
  const packName = name.trim() || 'pack';
  // A built-in unit's refusal is about switching it off, which this form does
  // not offer; the description already says it can only be renamed.
  const refusal = record && !isSystem ? retireRefusal(record) : null;

  const save = async () => {
    if (!name.trim()) {
      toast.error('Give the unit a name.');
      return;
    }
    const body: Record<string, unknown> = { name: name.trim(), code: code.trim() || undefined };
    if (!isSystem) {
      if (mode === 'pack') {
        const problem = baseUnitId
          ? unitConversionProblem(baseUnitId, factor)
          : 'Choose what one pack holds.';
        if (problem) {
          toast.error(problem);
          return;
        }
        body.baseUnitId = baseUnitId;
        body.factorToBase = Number(factor);
        body.unitMeasure = base?.unitMeasure ?? 'count';
      } else {
        body.unitMeasure = measure;
        if (record) body.baseUnitId = null;
      }
    }
    setIsSaving(true);
    const saved = await toast.run(
      () => (record ? mastersApi.update(record.id, body) : mastersApi.create({ kind: 'unit', ...body })),
      { success: record ? 'Saved.' : `${name.trim()} added.`, failure: 'Could not save.' },
    );
    setIsSaving(false);
    if (saved) await onSaved();
  };

  return (
    <Modal
      title={record ? `Edit ${record.name}` : 'Add a unit'}
      description={
        isSystem
          ? 'A built-in unit. You can rename it; what it measures stays as it is.'
          : 'A pack (strip, box, bottle) holds a number of another unit. A basic unit is what stock is counted in.'
      }
      icon={Layers}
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
        {!isSystem && (
          <Segmented
            ariaLabel="Kind of unit"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'pack', label: 'Pack — strip, box, bottle' },
              { value: 'basic', label: 'Basic unit — tablet, ml, gm' },
            ]}
          />
        )}

        <Field label="Name" required>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={mode === 'pack' ? 'Strip' : 'Tablet'}
            autoFocus
            className={inputClass}
          />
        </Field>

        {!isSystem && mode === 'pack' && (
          <div className="rounded-xl border border-border bg-muted/20 p-4">
            <span className="mb-1.5 block text-[13px] font-medium text-foreground">
              What one {packName} holds
            </span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="whitespace-nowrap text-foreground">1 {packName} =</span>
              <div className="w-24 shrink-0">
                <input
                  value={factor}
                  onChange={(event) => setFactor(event.target.value)}
                  inputMode="decimal"
                  placeholder="10"
                  aria-label="How many"
                  className={inputClass}
                />
              </div>
              <div className="min-w-[10rem] flex-1">
                <SelectBox value={baseUnitId} onChange={setBaseUnitId} aria-label="Of which unit">
                  <option value="">Choose a unit…</option>
                  {choices.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </SelectBox>
              </div>
            </div>
            {basic && Number(factor) > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                That is {Number((Number(factor) * basic.quantity).toFixed(4))} {basic.unitName} in
                one {packName}.
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              This is the clinic&apos;s default; an item can still set its own pack size.
            </p>
          </div>
        )}

        {!isSystem && mode === 'basic' && (
          <Field label="Counted as">
            <Segmented ariaLabel="Counted as" value={measure} onChange={setMeasure} options={MEASURE_OPTIONS} />
          </Field>
        )}

        <details className="rounded-xl border border-border bg-muted/20 px-4 py-2 [&[open]]:pb-4">
          <summary className="cursor-pointer select-none py-1 text-[13px] font-semibold text-foreground">
            More options
          </summary>
          <div className="mt-3">
            <Field label="Short code" hint="Printed on bills where space is short, e.g. STR.">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Optional"
                className={inputClass}
              />
            </Field>
          </div>
        </details>

        {record && record.itemCount > 0 && (
          <Notice tone="muted">
            {count(record.itemCount)} item{record.itemCount === 1 ? '' : 's'} use this. Renaming it
            renames it on all of them.
          </Notice>
        )}
        {refusal && <Notice tone="warning">{refusal}</Notice>}
      </div>
    </Modal>
  );
}
