'use client';

import { useCallback, useState } from 'react';
import type { SortDirections, TableSort } from './tableSort';

/**
 * A list's sort, remembered in this browser.
 *
 * Every list opens on its last sort rather than the default, so a pharmacist
 * who sorts the GRN register by supplier does not have to do it again on each
 * visit. Kept per list (`key`) and per browser: it is a viewing preference,
 * not data, so it never goes to the server.
 *
 * A stored column the list no longer offers (a column renamed or removed in
 * a later release) is ignored and the default used instead, so an old
 * preference can never send a sort the API refuses.
 */

const PREFIX = 'pharmacy.sort.';

function read<Column extends string>(
  key: string,
  directions: SortDirections<Column>,
): TableSort<Column> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { column?: unknown; direction?: unknown };
    if (typeof parsed.column !== 'string' || !(parsed.column in directions)) return null;
    if (parsed.direction !== 'ASC' && parsed.direction !== 'DESC') return null;
    return { column: parsed.column as Column, direction: parsed.direction };
  } catch {
    // Private windows and blocked storage: fall back to the default.
    return null;
  }
}

function write(key: string, sort: TableSort<string>): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(sort));
  } catch {
    // Storage full or blocked: the sort still applies for this visit.
  }
}

export function usePersistentSort<Column extends string>(
  key: string,
  fallback: TableSort<Column>,
  directions: SortDirections<Column>,
): [TableSort<Column>, (update: TableSort<Column> | ((current: TableSort<Column>) => TableSort<Column>)) => void] {
  const [sort, setSortState] = useState<TableSort<Column>>(() => read(key, directions) ?? fallback);

  const setSort = useCallback(
    (update: TableSort<Column> | ((current: TableSort<Column>) => TableSort<Column>)) => {
      setSortState((current) => {
        const next = typeof update === 'function' ? update(current) : update;
        write(key, next);
        return next;
      });
    },
    [key],
  );

  return [sort, setSort];
}

/** For a table that sorts itself (`DataTable` without `onSort`). */
export function readStoredSort(key: string): { id: string; desc: boolean } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { column?: unknown; direction?: unknown };
    if (typeof parsed.column !== 'string') return null;
    return { id: parsed.column, desc: parsed.direction === 'DESC' };
  } catch {
    return null;
  }
}

export function storeSort(key: string, sort: { id: string; desc: boolean } | null): void {
  try {
    if (sort) write(key, { column: sort.id, direction: sort.desc ? 'DESC' : 'ASC' });
    else window.localStorage.removeItem(PREFIX + key);
  } catch {
    // As above: the sort still applies for this visit.
  }
}
