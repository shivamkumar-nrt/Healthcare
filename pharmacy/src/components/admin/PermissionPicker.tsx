'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { count } from '@/lib/format';
import {
  countSelected,
  filterModules,
  setSlugs,
  toggleSlug,
  type PermissionEntry,
  type PermissionModule,
} from '@/lib/adminPermissions';
import { inputClass } from '@/components/ui/form';

/**
 * The permission checkboxes of a role, grouped the way the EMR's role editor
 * groups them: module → its pages (sidebar tabs) → its other actions.
 * A module's own checkbox turns every permission under it on or off.
 */
export function PermissionPicker({
  modules,
  selected,
  onChange,
  disabled,
}: {
  modules: PermissionModule[];
  selected: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const shown = useMemo(() => filterModules(modules, term), [modules, term]);
  const searching = term.trim().length > 0;

  const toggleOpen = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const box = (entry: PermissionEntry) => (
    <label
      key={entry.slug}
      title={entry.description ? `${entry.slug} - ${entry.description}` : entry.slug}
      className={`flex items-center gap-2 rounded-md px-2 py-1 text-[13px] ${
        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:bg-muted'
      }`}
    >
      <input
        type="checkbox"
        checked={selected.includes(entry.slug)}
        disabled={disabled}
        onChange={() => onChange(toggleSlug(selected, entry.slug))}
        className="h-4 w-4 accent-primary"
      />
      <span className="text-foreground">{entry.label}</span>
    </label>
  );

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Find a permission - module, page or slug"
          aria-label="Find a permission"
          className={`${inputClass} pl-9`}
        />
      </div>

      {shown.length === 0 ? (
        <p className="text-xs text-muted-foreground px-1">No permission matches that.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {shown.map((entry) => {
            const held = countSelected(selected, entry.slugs);
            const all = held === entry.slugs.length;
            const isOpen = searching || open.has(entry.id);
            return (
              <li key={entry.id}>
                <div className="flex items-center gap-2 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={all}
                    ref={(element) => {
                      if (element) element.indeterminate = held > 0 && !all;
                    }}
                    disabled={disabled}
                    onChange={() => onChange(setSlugs(selected, entry.slugs, !all))}
                    aria-label={`All of ${entry.label}`}
                    className="h-4 w-4 accent-primary"
                  />
                  <button
                    type="button"
                    onClick={() => toggleOpen(entry.id)}
                    aria-expanded={isOpen}
                    className="flex flex-1 items-center justify-between gap-2 text-left"
                  >
                    <span className="text-sm font-semibold text-foreground">{entry.label}</span>
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                      {count(held)} / {count(entry.slugs.length)}
                      {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                </div>
                {isOpen && (
                  <div className="space-y-3 border-t border-border bg-muted/20 px-3 py-3">
                    {entry.pages.length > 0 && (
                      <div>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                          Pages
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">{entry.pages.map(box)}</div>
                      </div>
                    )}
                    {entry.actionGroups.map((group) => (
                      <div key={group.feature}>
                        <p className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
                          {group.label}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
                          {group.permissions.map(box)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
