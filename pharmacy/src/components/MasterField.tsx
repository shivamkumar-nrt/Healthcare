'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { mastersApi, type MasterKind, type MasterRecord } from '@/lib/pharmacyApi';
import { mergeOptions } from '@/lib/itemStandards';

export interface ComboOption {
  name: string;
  /** A second line under the name, e.g. what an HSN heading covers. */
  description?: string;
}

/**
 * A dropdown of what is already in a catalogue master, plus the standard
 * names for it, that still accepts a name that is not in either.
 *
 * The decision behind it: pick from the list, add to it inline if you are
 * allowed to. Reaching this form at all needs the same permission that adds a
 * master record, so a name typed here is filed by the server rather than
 * refused — while the list of what already exists is right there, which is
 * what stops a 33rd spelling of Sun Pharma being invented by accident.
 *
 * It used to be a native `<datalist>`, which only suggests once you type and
 * shows nothing at all while a new clinic's masters are empty. This opens on
 * click, lists the clinic's own entries first and the standard names after
 * (so an empty master still offers "Tablet", "Cream"…), filters as you type,
 * and works from the keyboard: ↑↓ to move, Enter to pick, Esc to close.
 */
export function MasterField({
  kind,
  value,
  onChange,
  standards = [],
  options: extraOptions,
  describe,
  required,
  placeholder,
  id,
  className,
  invalid,
}: {
  /** The master to read; omit for a list given only through `options`. */
  kind?: MasterKind;
  value: string;
  onChange: (value: string) => void;
  /** Standard names offered after the clinic's own entries. */
  standards?: readonly string[];
  /** Options that do not come from a master (e.g. the tax master's HSNs). */
  options?: readonly ComboOption[];
  /** A description for a standard name, shown under it. */
  describe?: (name: string) => string | undefined;
  required?: boolean;
  placeholder?: string;
  id?: string;
  /** The host form's field style, so this looks like the inputs beside it. */
  className?: string;
  invalid?: boolean;
}) {
  const listId = useId();
  const [records, setRecords] = useState<MasterRecord[]>([]);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  // What the operator is typing, as opposed to a value picked into the box:
  // the list filters on typing, and shows everything after a pick.
  const [filtering, setFiltering] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!kind) return;
    let cancelled = false;
    // Safe read: a list that cannot load still leaves the standards and an
    // ordinary text box, so the item can be saved.
    void mastersApi.list(kind, { limit: 200 }).then((page) => {
      if (!cancelled) setRecords(page.rows.filter((row) => row.isActive !== false));
    });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  const groups = useMemo(() => {
    const own: ComboOption[] = [
      ...(extraOptions ?? []),
      ...records.map((record) => ({ name: record.name })),
    ];
    const merged = mergeOptions(
      own.map((option) => option.name),
      standards,
    );
    const ownByName = new Map(own.map((option) => [option.name.trim().toLowerCase(), option]));
    const term = filtering ? value.trim().toLowerCase() : '';
    const matches = (option: ComboOption) =>
      !term ||
      option.name.toLowerCase().includes(term) ||
      (option.description ?? '').toLowerCase().includes(term);
    return {
      own: merged.own
        .map((name) => ownByName.get(name.toLowerCase()) ?? { name })
        .filter(matches),
      standard: merged.standard
        .map((name) => ({ name, description: describe?.(name) }))
        .filter(matches),
    };
  }, [records, extraOptions, standards, describe, value, filtering]);

  const flat = useMemo(() => [...groups.own, ...groups.standard], [groups]);
  const trimmed = value.trim();
  const known = flat.some((option) => option.name.toLowerCase() === trimmed.toLowerCase()) ||
    [...(extraOptions ?? []), ...records].some((option) => option.name.toLowerCase() === trimmed.toLowerCase()) ||
    standards.some((name) => name.toLowerCase() === trimmed.toLowerCase());

  const pick = (name: string) => {
    onChange(name);
    setFiltering(false);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${highlight}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlight(0);
        return;
      }
      setHighlight((prev) => Math.min(prev + 1, Math.max(flat.length - 1, 0)));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter' && open) {
      // Enter picks while the list is open; closed, it is the form's Enter.
      event.preventDefault();
      const option = flat[highlight];
      if (option) pick(option.name);
      else setOpen(false);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  const baseClass =
    className ?? 'w-full bg-background border border-border rounded-lg p-2 text-foreground';

  const renderOption = (option: ComboOption, index: number) => {
    const selected = option.name.toLowerCase() === trimmed.toLowerCase();
    return (
      <li
        key={`${option.name}-${index}`}
        role="option"
        aria-selected={index === highlight}
        data-index={index}
        onMouseDown={(event) => {
          // Keep focus in the input so blur does not close before the pick.
          event.preventDefault();
          pick(option.name);
        }}
        onMouseEnter={() => setHighlight(index)}
        className={`flex cursor-pointer items-start gap-2 px-3 py-1.5 text-sm ${
          index === highlight ? 'bg-primary/10 text-foreground' : 'text-foreground'
        }`}
      >
        <Check className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${selected ? 'text-primary-emphasis' : 'invisible'}`} />
        <span className="min-w-0">
          <span className="block truncate">{option.name}</span>
          {option.description && (
            <span className="block text-xs text-muted-foreground">{option.description}</span>
          )}
        </span>
      </li>
    );
  };

  return (
    <span className="relative block">
      <input
        ref={inputRef}
        id={id}
        required={required}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setFiltering(true);
          setOpen(true);
          setHighlight(0);
        }}
        onFocus={() => {
          setFiltering(false);
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={`${baseClass} pr-9 ${invalid ? 'border-danger!' : ''}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={open ? 'Close list' : 'Open list'}
        onMouseDown={(event) => {
          event.preventDefault();
          if (open) {
            setOpen(false);
          } else {
            setFiltering(false);
            setOpen(true);
            inputRef.current?.focus();
          }
        }}
        className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (flat.length > 0 || (trimmed && !known)) && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-card py-1 shadow-xl"
        >
          {groups.own.length > 0 && (
            <li className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" role="presentation">
              Your list
            </li>
          )}
          {groups.own.map((option, index) => renderOption(option, index))}
          {groups.standard.length > 0 && (
            <li className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground" role="presentation">
              Standard
            </li>
          )}
          {groups.standard.map((option, index) => renderOption(option, groups.own.length + index))}
          {/* Only a master list grows on save; a box with given options keeps the text as typed. */}
          {kind && trimmed && !known && (
            <li className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-xs text-info-emphasis" role="presentation">
              <Plus className="h-3 w-3" /> &ldquo;{trimmed}&rdquo; is new — it will be added to the list on save
            </li>
          )}
        </ul>
      )}
    </span>
  );
}
