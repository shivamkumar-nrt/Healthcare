'use client';

import React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { money } from '@/lib/format';
import { totalTax, type TaxHeads } from '@/lib/accountsGst';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';

/**
 * Pieces the GST screens' tables share: the rupee columns every return
 * carries and the totals line under a return table.
 */

/**
 * One GST table's sort, with the tableSort rules, remembered in this browser
 * under `key` (`usePersistentSort`) so the list reopens on the last sort.
 */
export function useGstTableSort<C extends string>(key: string, initial: TableSort<C>, directions: SortDirections<C>) {
  const [sort, setSort] = usePersistentSort(key, initial, directions);
  const onSort = (column: C) => setSort((current) => toggleSort(current, column, directions));
  return { sort, onSort };
}

/** A right-aligned rupee column. `sortable` only where the list already sorts on it. */
export function moneyColumn<T>(
  id: string,
  header: string,
  value: (row: T) => number | string,
  { sortable = false, className = '' }: { sortable?: boolean; className?: string } = {},
): ColumnDef<T> {
  return {
    id,
    header,
    enableSorting: sortable,
    meta: { align: 'right', className: `text-xs tabular-nums text-foreground ${className}` },
    cell: ({ row }) => money(value(row.original)),
  };
}

/** Taxable, CGST, SGST, IGST, cess and the tax they add up to. */
export function headColumns<T>(heads: (row: T) => TaxHeads, idPrefix = ''): ColumnDef<T>[] {
  return [
    moneyColumn<T>(`${idPrefix}taxableValue`, 'Taxable', (row) => heads(row).taxableValue),
    moneyColumn<T>(`${idPrefix}cgst`, 'CGST', (row) => heads(row).cgst),
    moneyColumn<T>(`${idPrefix}sgst`, 'SGST', (row) => heads(row).sgst),
    moneyColumn<T>(`${idPrefix}igst`, 'IGST', (row) => heads(row).igst),
    moneyColumn<T>(`${idPrefix}cess`, 'Cess', (row) => heads(row).cess),
    moneyColumn<T>(`${idPrefix}tax`, 'Tax', (row) => totalTax(heads(row)), { className: 'text-warning-emphasis' }),
  ];
}

/**
 * The return's totals, kept in sight under the table (`footerContent`): the
 * figures the old totals row carried, each beside its column's name.
 */
export function TotalsFooter({ items }: { items: ReadonlyArray<readonly [string, React.ReactNode]> }) {
  return (
    <div className="flex flex-wrap items-baseline justify-end gap-x-5 gap-y-1 text-xs tabular-nums font-black text-primary-emphasis">
      <span>Totals</span>
      {items.map(([label, value]) => (
        <span key={label} className="inline-flex items-baseline gap-1.5">
          <span className="font-semibold text-muted-foreground">{label}</span>
          {value}
        </span>
      ))}
    </div>
  );
}

/** Totals for the tax-head columns, in their order. */
export function headTotals(heads: TaxHeads): Array<readonly [string, React.ReactNode]> {
  return [
    ['Taxable', money(heads.taxableValue)],
    ['CGST', money(heads.cgst)],
    ['SGST', money(heads.sgst)],
    ['IGST', money(heads.igst)],
    ['Cess', money(heads.cess)],
    ['Tax', money(totalTax(heads))],
  ];
}
