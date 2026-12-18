'use client';

import React, { useCallback, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUpDown, Loader2 } from 'lucide-react';
import { apiGetSafe } from '@/lib/http';
import { purchaseApi } from '@/lib/pharmacyApi';
import { useRBAC } from '@/lib/rbacStore';
import type { StockSupplyMode } from '@/lib/stockSupplyMode';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { ariaSort, toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { SelectBox, inputClass } from '@/components/ui/form';

/**
 * The pieces the purchase document screens share — orders, the GRN register,
 * supplier bills, checking and import — so the five read as one module.
 *
 * Kept beside the orders page rather than in `components/`, because nothing
 * outside Purchase uses them; the vocabulary underneath is still the app's
 * own (`components/ui/form.tsx`, the glass panels, the theme tokens).
 */

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

/** The header card every purchase screen opens with. */
export function PageHeader({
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
      <div className="min-w-0">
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
  warning: 'text-warning-emphasis',
  danger: 'text-danger-emphasis',
  success: 'text-success-emphasis',
} as const;

export type TileTone = keyof typeof TILE_TONES;

/** One figure on the KPI row, the way the stock screen draws them. */
export function KpiTile({
  label,
  value,
  hint,
  tone = 'foreground',
  onClick,
  active = false,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: TileTone;
  /** A tile that filters the list below it. */
  onClick?: () => void;
  active?: boolean;
}) {
  const body = (
    <>
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className={`text-xl font-black mt-1 tabular-nums ${TILE_TONES[tone]}`}>{value}</div>
      {hint && <div className="text-[11px] text-muted-foreground mt-1">{hint}</div>}
    </>
  );
  const frame = `glass-card p-4 rounded-2xl border text-left ${active ? 'border-primary ring-1 ring-primary/30' : 'border-border'}`;
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={`${frame} hover:border-primary transition-colors`}>
      {body}
    </button>
  ) : (
    <div className={frame}>{body}</div>
  );
}

/** The filter strip under the tiles. */
export function FilterBar({ children }: { children: React.ReactNode }) {
  return <div className="glass-panel p-4 rounded-2xl flex flex-wrap items-end gap-3">{children}</div>;
}

/** A labelled control inside the filter strip. */
export function FilterField({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block text-[11px] font-semibold text-muted-foreground ${className}`}>
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/** From / to, as the reports screen takes them. */
export function DateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  return (
    <>
      <FilterField label="From" className="w-40">
        <input type="date" value={from} max={to || undefined} onChange={(event) => onFrom(event.target.value)} className={inputClass} />
      </FilterField>
      <FilterField label="To" className="w-40">
        <input type="date" value={to} min={from || undefined} onChange={(event) => onTo(event.target.value)} className={inputClass} />
      </FilterField>
    </>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export const tableFrameClass = 'glass-panel rounded-2xl overflow-hidden border border-border';
export const theadRowClass =
  'text-xs font-semibold text-muted-foreground bg-card border-b border-border tracking-wider';

/**
 * A header that sorts the list. The arrow only shows on the sorted column;
 * the rest carry faint chevrons, which say "sortable" without claiming an
 * order the table is not in.
 */
export function SortableHeader<Column extends string>({
  column,
  label,
  sort,
  onSort,
  align = 'left',
}: {
  column: Column;
  label: string;
  sort: TableSort<Column>;
  onSort: (column: Column) => void;
  align?: 'left' | 'right' | 'center';
}) {
  const isActive = sort.column === column;
  const Icon = !isActive ? ChevronsUpDown : sort.direction === 'ASC' ? ArrowUp : ArrowDown;
  const alignment = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <th aria-sort={ariaSort(sort, column)} className={`py-3.5 px-3 whitespace-nowrap ${alignment}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label.toLowerCase()}`}
        className={`inline-flex items-center gap-1 hover:text-foreground transition-colors ${isActive ? 'text-foreground' : ''}`}
      >
        {label}
        <Icon aria-hidden className={`w-3 h-3 ${isActive ? 'text-primary-emphasis' : 'opacity-40'}`} />
      </button>
    </th>
  );
}

/** The one row a table shows when it has no rows: loading, failed, or empty. */
export function TableMessage({
  colSpan,
  isLoading,
  error,
  empty,
  onRetry,
}: {
  colSpan: number;
  isLoading: boolean;
  error: string | null;
  empty: React.ReactNode;
  onRetry?: () => void;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-16 text-center text-muted-foreground text-xs">
        {isLoading ? (
          <span className="inline-flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </span>
        ) : error ? (
          <span className="inline-flex flex-col items-center gap-2 text-danger-emphasis">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> {error}
            </span>
            {onRetry && (
              <button type="button" onClick={onRetry} className="font-bold text-foreground underline underline-offset-2">
                Try again
              </button>
            )}
          </span>
        ) : (
          empty
        )}
      </td>
    </tr>
  );
}

const STATUS_TONES: Record<string, string> = {
  Draft: 'bg-muted text-muted-foreground border-border',
  Ordered: 'bg-info/15 text-info-emphasis border-info/40',
  'Partially Received': 'bg-warning/20 text-warning-emphasis border-warning/40',
  Received: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-danger/15 text-danger-emphasis border-danger/40',
  Unpaid: 'bg-danger/15 text-danger-emphasis border-danger/40',
  'Partially Paid': 'bg-warning/20 text-warning-emphasis border-warning/40',
  Paid: 'bg-success/20 text-success-emphasis border-success/40',
};

/** An order or bill status as a pill, one colour per meaning across the module. */
export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full border text-[11px] font-bold ${
        STATUS_TONES[status] ?? 'bg-muted text-muted-foreground border-border'
      }`}
    >
      {status}
    </span>
  );
}

/** A row action: an icon button with its name for screen readers. */
export function RowAction({
  label,
  icon: Icon,
  onClick,
  disabled,
  title,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-label={label}
      className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}

/** Sort state for a list the browser holds in full. */
export function useClientSort<Column extends string>(
  initial: TableSort<Column>,
  directions: SortDirections<Column>,
) {
  const [sort, setSort] = useState<TableSort<Column>>(initial);
  const onSort = useCallback(
    (column: Column) => setSort((current) => toggleSort(current, column, directions)),
    [directions],
  );
  return { sort, onSort };
}

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

export type SupplierOption = { id: string; name: string; code?: string };

/** Active suppliers, for the pickers and filters. Loaded once per screen. */
export function useSupplierOptions(enabled: boolean): SupplierOption[] {
  const [options, setOptions] = useState<SupplierOption[]>([]);
  const load = useCallback(async () => {
    if (!enabled) return;
    setOptions(await purchaseApi.supplierOptions());
  }, [enabled]);
  useLoadEffect(load, [load]);
  return options;
}

export function SupplierSelect({
  value,
  onChange,
  options,
  allLabel,
  placeholder = 'Pick a supplier',
  ...rest
}: {
  value: string;
  onChange: (value: string) => void;
  options: SupplierOption[];
  /** Offer an "all" choice (filters) instead of a placeholder (forms). */
  allLabel?: string;
  placeholder?: string;
} & Pick<
  React.ComponentProps<typeof SelectBox>,
  'compact' | 'disabled' | 'id' | 'title' | 'aria-label' | 'required'
>) {
  return (
    <SelectBox value={value} onChange={onChange} {...rest}>
      <option value="">{allLabel ?? placeholder}</option>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
          {option.code ? ` (${option.code})` : ''}
        </option>
      ))}
    </SelectBox>
  );
}

interface WarehouseOption {
  id: string;
  name: string;
  isDefault: boolean;
}

/**
 * Where a delivery is put, by the clinic's warehouse-management setting:
 *
 * - godown: a godown, chosen from the godowns (default preselected);
 * - hub: always the master pharmacy, shown, not chosen;
 * - off: the pharmacy in use, shown, not chosen.
 *
 * A single-pharmacy clinic has nothing to choose or show: the API books stock
 * on the batch. `defaultValue` is `warehouse:<id>`, `pharmacy:<id>` or ''.
 */
export interface ReceivingLocations {
  mode: StockSupplyMode;
  /** Godown mode only. */
  warehouses: WarehouseOption[];
  /** Hub and off: the one place stock goes, shown read-only. */
  fixed: { id: string; name: string; note: string } | null;
  defaultValue: string;
}

export function useReceivingLocations(): ReceivingLocations {
  const { usesCounters, allCounters, activePharmacyId, activeBranch, stockSupplyMode, hubPharmacyId } =
    useRBAC();
  const mode: StockSupplyMode = usesCounters ? stockSupplyMode : 'off';
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const load = useCallback(async () => {
    if (!usesCounters || mode !== 'godown') {
      setWarehouses([]);
      return;
    }
    setWarehouses(await apiGetSafe<WarehouseOption[]>('/pharmacy/warehouses/options', []));
  }, [usesCounters, mode]);
  useLoadEffect(load, [load]);

  if (!usesCounters) return { mode, warehouses: [], fixed: null, defaultValue: '' };
  if (mode === 'godown') {
    const preferred = warehouses.find((row) => row.isDefault) ?? warehouses[0];
    return {
      mode,
      warehouses,
      fixed: null,
      defaultValue: preferred ? `warehouse:${preferred.id}` : '',
    };
  }
  if (mode === 'hub') {
    if (!hubPharmacyId) return { mode, warehouses: [], fixed: null, defaultValue: '' };
    const hubName = allCounters.find((counter) => counter.id === hubPharmacyId)?.name ?? 'the hub';
    return {
      mode,
      warehouses: [],
      fixed: { id: hubPharmacyId, name: hubName, note: 'Master pharmacy (hub) — all stock is received here' },
      defaultValue: `pharmacy:${hubPharmacyId}`,
    };
  }
  if (!activePharmacyId) return { mode, warehouses: [], fixed: null, defaultValue: '' };
  return {
    mode,
    warehouses: [],
    fixed: { id: activePharmacyId, name: activeBranch.name, note: 'The pharmacy in use receives its own stock' },
    defaultValue: `pharmacy:${activePharmacyId}`,
  };
}

/** Whether the "Receive into" field is drawn at all. */
export function hasReceivingChoice(locations: ReceivingLocations): boolean {
  return locations.mode === 'godown' ? locations.warehouses.length > 0 : locations.fixed !== null;
}

/** The API fields for a `warehouse:<id>` / `pharmacy:<id>` choice. */
export function receivingTarget(value: string): { warehouseId?: string; pharmacyId?: string } {
  const [type, id] = value.split(':');
  if (type === 'warehouse' && id) return { warehouseId: id };
  if (type === 'pharmacy' && id) return { pharmacyId: id };
  return {};
}

/**
 * A godown dropdown in godown mode; in hub and off modes there is nothing to
 * choose, so the place is shown read-only.
 */
export function ReceivingLocationSelect({
  value,
  onChange,
  locations,
}: {
  value: string;
  onChange: (value: string) => void;
  locations: ReceivingLocations;
}) {
  if (locations.mode !== 'godown') {
    return (
      <div
        className={`${inputClass} flex flex-col justify-center !h-auto min-h-10 py-1.5 bg-muted/40`}
        aria-label="Receive into"
      >
        <span className="font-semibold text-foreground truncate">{locations.fixed?.name ?? '—'}</span>
        {locations.fixed && <span className="text-[11px] text-muted-foreground">{locations.fixed.note}</span>}
      </div>
    );
  }
  return (
    <SelectBox value={value} onChange={onChange} aria-label="Receive into godown">
      {locations.warehouses.map((warehouse) => (
        <option key={warehouse.id} value={`warehouse:${warehouse.id}`}>
          {warehouse.name}
          {warehouse.isDefault ? ' (default)' : ''}
        </option>
      ))}
    </SelectBox>
  );
}

/** A failed read, in the words of the error. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
