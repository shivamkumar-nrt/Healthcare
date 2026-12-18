'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowUpRight,
  BookOpen,
  LayoutDashboard,
  Loader2,
  MapPin,
  Scale,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { inventoryApi, type Medicine } from '@/lib/pharmacyApi';
import { useTypeahead } from '@/lib/useTypeahead';
import { inputClass } from '@/components/ui/form';

/**
 * The pieces the four inventory stock views share: header card, KPI tile,
 * item picker, CSV download and the strip that moves
 * between the views. Colocated with the ledger rather than in `components/`
 * so these screens stay self-contained.
 */

// ---------------------------------------------------------------------------
// Header and tiles
// ---------------------------------------------------------------------------

export function StockPageHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  subtitle: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 glass-panel p-5 rounded-2xl">
      <div>
        <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
          <Icon className="w-5 h-5 text-primary-emphasis" /> {title}
        </h1>
        <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const TILE_TONES = {
  primary: 'text-primary-emphasis',
  foreground: 'text-foreground',
  info: 'text-info-emphasis',
  success: 'text-success-emphasis',
  warning: 'text-warning-emphasis',
  danger: 'text-danger-emphasis',
} as const;

export function KpiTile({
  label,
  value,
  hint,
  tone = 'foreground',
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: keyof typeof TILE_TONES;
}) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-xl font-black mt-1 tabular-nums ${TILE_TONES[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Moving between the stock views
// ---------------------------------------------------------------------------

// Each view is its own page, so a tab is named exactly as the page it opens
// is headed, and the ones that leave this page carry the leave-arrow.
export const STOCK_VIEWS = [
  { href: '/inventory/dashboard', label: 'Stock dashboard', icon: LayoutDashboard },
  { href: '/inventory/ledger', label: 'Stock ledger', icon: BookOpen },
  { href: '/inventory/adjustments', label: 'Stock adjustment', icon: SlidersHorizontal },
  { href: '/inventory/valuation', label: 'Stock valuation', icon: Scale },
  { href: '/inventory/racks', label: 'Rack / Location stock', icon: MapPin },
] as const;

export function StockViewsNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Stock views"
      className="flex flex-wrap items-center gap-1 bg-background p-1 rounded-xl border border-border text-xs w-fit"
    >
      {STOCK_VIEWS.map((view) => {
        const active = pathname?.endsWith(view.href);
        return (
          <Link
            key={view.href}
            href={view.href}
            aria-current={active ? 'page' : undefined}
            title={active ? undefined : `Opens ${view.label}`}
            className={`px-3 py-1.5 rounded-lg font-bold inline-flex items-center gap-1.5 transition-all ${
              active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <view.icon className="w-3.5 h-3.5" />
            {view.label}
            {!active && <ArrowUpRight className="w-3 h-3 opacity-70" aria-label="opens another page" />}
          </Link>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const thClass = 'py-3.5 px-4';
export const tdClass = 'py-3 px-4';

/** The one row a table shows while loading or when it has nothing. */
export function TableMessageRow({
  colSpan,
  isLoading,
  loading = 'Loading…',
  empty,
}: {
  colSpan: number;
  isLoading: boolean;
  loading?: string;
  empty: React.ReactNode;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-14 text-center text-muted-foreground text-xs">
        {isLoading ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-emphasis" /> {loading}
          </span>
        ) : (
          empty
        )}
      </td>
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Item picker
// ---------------------------------------------------------------------------

export interface PickedItem {
  id: string;
  name: string;
  code: string;
}

/**
 * A search box that settles on one item. Once chosen it shows as a chip with
 * a clear button, so a filter on one item cannot be mistaken for a text
 * search that happens to match it.
 */
export function ItemPicker({
  value,
  onChange,
  placeholder = 'Search an item by name or code…',
  compact,
  autoFocus,
}: {
  value: PickedItem | null;
  onChange: (item: PickedItem | null) => void;
  placeholder?: string;
  compact?: boolean;
  autoFocus?: boolean;
}) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const { results, isSearching } = useTypeahead<Medicine>(
    term,
    async (text) => (await inventoryApi.searchMedicines(text, { limit: 10 })).data,
    { enabled: !value },
  );

  if (value) {
    return (
      <div
        className={`${inputClass} flex items-center justify-between gap-2 ${compact ? 'h-9' : ''}`}
        title={value.name}
      >
        <span className="truncate">
          <span className="font-semibold text-foreground">{value.name}</span>{' '}
          <span className="text-xs text-muted-foreground tabular-nums">{value.code}</span>
        </span>
        <button
          type="button"
          onClick={() => {
            onChange(null);
            setTerm('');
          }}
          aria-label="Clear item"
          className="text-muted-foreground hover:text-foreground shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="relative">
      <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={term}
        autoFocus={autoFocus}
        onChange={(event) => {
          setTerm(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label="Item"
        className={`${inputClass} pl-9 ${compact ? 'h-9' : ''}`}
      />
      {isSearching && (
        <Loader2 className="w-3.5 h-3.5 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-primary-emphasis" />
      )}
      {open && term.trim().length >= 2 && !isSearching && (
        <ul className="absolute z-30 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border border-border bg-card shadow-lg text-sm">
          {results.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-muted-foreground">No item matches.</li>
          ) : (
            results.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    onChange({ id: item.id, name: item.name, code: item.code });
                    setOpen(false);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-muted"
                >
                  <span className="font-semibold text-foreground">{item.name}</span>
                  <span className="block text-[11px] text-muted-foreground tabular-nums">
                    {item.code}
                    {item.strength ? ` • ${item.strength}` : ''}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/**
 * The ledger's one search box. Typed text filters the movements (item name or
 * code, movement code, bill / GRN number, reason) and offers the items it
 * matches; picking one pins it as a chip, and the box then searches within
 * that item's movements.
 */
export function LedgerSearch({
  item,
  onItemChange,
  search,
  onSearchChange,
  inputRef,
}: {
  item: PickedItem | null;
  onItemChange: (item: PickedItem | null) => void;
  search: string;
  onSearchChange: (value: string) => void;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const [open, setOpen] = useState(false);
  const { results, isSearching } = useTypeahead<Medicine>(
    search,
    async (text) => (await inventoryApi.searchMedicines(text, { limit: 8 })).data,
    { enabled: !item },
  );
  const showItems = open && !item && search.trim().length >= 2 && !isSearching && results.length > 0;

  return (
    <div className="relative w-full sm:w-auto sm:min-w-72 sm:max-w-md sm:flex-1">
      <div
        className={`${inputClass} flex items-center gap-1.5 pl-2.5 pr-2 focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15`}
      >
        <Search className="pointer-events-none h-4 w-4 shrink-0 text-muted-foreground" />
        {item && (
          <span
            className="inline-flex max-w-[55%] shrink-0 items-center gap-1 rounded-md bg-primary/10 pl-2 pr-1 py-0.5 text-xs font-semibold text-primary-emphasis"
            title={`Showing only ${item.name}`}
          >
            <span className="truncate">{item.name}</span>
            <button
              type="button"
              onClick={() => onItemChange(null)}
              aria-label={`Stop following ${item.name}`}
              className="rounded hover:bg-primary/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        )}
        <input
          ref={inputRef}
          type="search"
          value={search}
          onChange={(event) => {
            onSearchChange(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
            if (event.key === 'Backspace' && !search && item) onItemChange(null);
          }}
          placeholder={item ? 'Search within this item…' : 'Search item, bill / GRN no. or reason…'}
          aria-label="Search the ledger"
          // The box around it carries the border and focus ring, not this field.
          className="min-w-0 flex-1 h-full border-0 bg-transparent p-0 text-[13px] shadow-none outline-hidden focus-visible:shadow-none focus-visible:outline-hidden placeholder:text-muted-foreground/70"
        />
        {isSearching && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary-emphasis" />}
      </div>
      {showItems && (
        <ul className="absolute z-30 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border border-border bg-card shadow-lg text-sm">
          <li className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted-foreground">
            Pick an item to see only its movements
          </li>
          {results.map((medicine) => (
            <li key={medicine.id}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onItemChange({ id: medicine.id, name: medicine.name, code: medicine.code });
                  onSearchChange('');
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-muted"
              >
                <span className="font-semibold text-foreground">{medicine.name}</span>
                <span className="block text-[11px] text-muted-foreground tabular-nums">
                  {medicine.code}
                  {medicine.strength ? ` • ${medicine.strength}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Saves CSV text, with the BOM Excel needs to read ₹ and accents. */
export function saveCsv(filename: string, csv: string): void {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
