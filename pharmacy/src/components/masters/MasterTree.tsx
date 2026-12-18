'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Plus, Sparkles } from 'lucide-react';
import { useToast } from '@/lib/toast';
import { mastersApi, type MasterKind, type MasterRecord } from '@/lib/pharmacyApi';
import { COMMON_MASTERS, childLabel, masterKindMeta, masterTreeRows, missingCommon } from '@/lib/masters';
import { count } from '@/lib/format';
import { buttonClass } from '@/components/ui/form';
import { Actions, type RowActions } from './UnitsView';

/**
 * A list that nests inside itself — categories, therapeutic classes — drawn
 * as a tree. Each row adds the level below it, so the add form never has to
 * ask where a new record goes.
 */
export function MasterTree({
  kind,
  rows,
  search,
  onAddChild,
  ...actions
}: RowActions & {
  kind: MasterKind;
  rows: MasterRecord[];
  search: string;
  onAddChild: (parent: MasterRecord) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const visible = useMemo(() => masterTreeRows(rows, collapsed, search), [rows, collapsed, search]);
  const child = childLabel(kind);

  const toggle = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (visible.length === 0) {
    return <p className="p-6 text-sm text-muted-foreground">Nothing matches that search.</p>;
  }

  return (
    <ul className="divide-y divide-border" aria-label={masterKindMeta(kind).title}>
      {visible.map(({ record, depth, hasChildren, isOpen }) => (
        <li key={record.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-muted/40">
          <div className="flex min-w-0 flex-1 items-center gap-2" style={{ paddingLeft: `${depth * 1.5}rem` }}>
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggle(record.id)}
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${record.name}`}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted"
              >
                {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </button>
            ) : (
              <span className="w-5" aria-hidden />
            )}
            <span className="truncate text-sm font-medium text-foreground">{record.name}</span>
            {record.code && <span className="text-xs text-muted-foreground">{record.code}</span>}
          </div>
          <span className="text-xs tabular-nums text-muted-foreground">
            {count(record.itemCount)} item{record.itemCount === 1 ? '' : 's'}
          </span>
          {actions.canEdit && (
            <button
              onClick={() => onAddChild(record)}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-info hover:bg-muted"
              title={`Add a ${child} inside ${record.name}`}
            >
              + Add {child}
            </button>
          )}
          <Actions row={record} {...actions} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The usual entries for a fresh list, ticked and added in one go. Offered on
 * an empty list, and on request once it has entries of its own.
 */
export function QuickStart({
  kind,
  rows,
  onAdded,
  onClose,
}: {
  kind: MasterKind;
  rows: MasterRecord[];
  onAdded: () => Promise<void>;
  onClose?: () => void;
}) {
  const toast = useToast();
  const missing = missingCommon(kind, rows);
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set((COMMON_MASTERS[kind]?.preselected ?? []).filter((name) => missing.includes(name))),
  );
  const [isSaving, setIsSaving] = useState(false);
  const meta = masterKindMeta(kind);

  if (missing.length === 0) return null;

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
    // One at a time, in the order shown: the list is short and each is its
    // own record, so one refusal leaves the rest standing.
    for (const name of missing.filter((entry) => picked.has(entry))) {
      try {
        await mastersApi.create({ kind, name });
        added += 1;
      } catch {
        failed.push(name);
      }
    }
    setIsSaving(false);
    if (added) toast.success(`${added} ${added === 1 ? meta.singular : meta.title.toLowerCase()} added.`);
    if (failed.length) toast.error(`Could not add ${failed.join(', ')}.`);
    await onAdded();
  };

  return (
    <section className="rounded-xl border border-info/30 bg-info/5 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-foreground">
            <Sparkles className="w-4 h-4 text-info" />
            Start with common {meta.title.toLowerCase()}
          </h2>
          <p className="text-xs text-muted-foreground">
            Tick the ones you use and add them in one go. You can rename or delete any later.
          </p>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-xs text-muted-foreground hover:text-foreground">
            Close
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {missing.map((name) => {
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
      <div className="flex items-center gap-3">
        <button onClick={addPicked} disabled={isSaving || picked.size === 0} className={buttonClass.primary}>
          {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          Add {picked.size} selected
        </button>
        <button
          type="button"
          onClick={() => setPicked(picked.size === missing.length ? new Set() : new Set(missing))}
          className="text-xs text-info hover:underline"
        >
          {picked.size === missing.length ? 'Clear all' : 'Select all'}
        </button>
      </div>
    </section>
  );
}
