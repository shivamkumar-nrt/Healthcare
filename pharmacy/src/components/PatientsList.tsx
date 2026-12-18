'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle } from 'lucide-react';
import { profilesApi, type CustomerListRow, type CustomerListSort } from '@/lib/pharmacyApi';
import { count, formatDate, money } from '@/lib/format';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { HoverInfo } from '@/components/ui/HoverInfo';

const SORT_DIRECTIONS: SortDirections<CustomerListSort> = {
  lastVisit: 'DESC',
  bought: 'DESC',
  outstanding: 'DESC',
  bills: 'DESC',
  name: 'ASC',
};
const DEFAULT_SORT: TableSort<CustomerListSort> = { column: 'lastVisit', direction: 'DESC' };

type Show = 'all' | 'dues' | 'recent';
const SHOW_OPTIONS: ReadonlyArray<{ value: Show; label: string }> = [
  { value: 'all', label: 'All patients' },
  { value: 'dues', label: 'Has dues' },
  { value: 'recent', label: 'Visited in 30 days' },
];

/**
 * Patients › everyone billed at the pharmacy, newest visit first, so nobody
 * has to remember a name or number to find a patient. Search narrows the list
 * as it is typed; a row opens the patient.
 */
export function PatientsList({ onOpen }: { onOpen: (patientId: string) => void }) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = usePersistentSort('patients.list', DEFAULT_SORT, SORT_DIRECTIONS);
  const [rows, setRows] = useState<CustomerListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await profilesApi.customers({
        page,
        limit: pageSize,
        search: search.trim() || undefined,
        sortBy: sort.column,
        sortOrder: sort.direction,
        hasDues: show === 'dues' || undefined,
        visitedWithinDays: show === 'recent' ? 30 : undefined,
      });
      setRows(result.data);
      setTotal(Number(result.meta?.totalItems ?? result.data.length));
      setError(null);
    } catch (caught) {
      setRows([]);
      setTotal(0);
      setError(caught instanceof Error ? caught.message : 'Could not load the patients.');
    } finally {
      setIsLoading(false);
    }
  }, [page, pageSize, search, sort, show]);

  useDebouncedLoadEffect(load, [load], 250);

  const columns = useMemo<ColumnDef<CustomerListRow>[]>(
    () => [
      {
        id: 'name',
        header: 'Patient',
        enableSorting: true,
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => (
          <HoverInfo
            content={
              <div className="space-y-0.5 text-xs">
                <p className="font-semibold text-foreground">{row.name}</p>
                <p>Patient no. {row.patientNumber ?? '—'}</p>
                <p>Mobile {row.mobile ?? '—'}</p>
                <p>First visit {formatDate(row.firstVisit)}</p>
              </div>
            }
          >
            {row.name || '—'}
          </HoverInfo>
        ),
      },
      {
        id: 'patientNumber',
        header: 'Patient no.',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.patientNumber ?? '—',
      },
      {
        id: 'mobile',
        header: 'Mobile',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.mobile ?? '—',
      },
      {
        id: 'lastVisit',
        header: 'Last visit',
        enableSorting: true,
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.lastVisit),
      },
      {
        id: 'bills',
        header: 'Bills',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => count(row.bills),
      },
      {
        id: 'bought',
        header: 'Bought',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.bought),
      },
      {
        id: 'outstanding',
        header: 'Outstanding',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-semibold' },
        cell: ({ row: { original: row } }) => (
          <span className={row.outstanding > 0 ? 'text-warning-emphasis' : 'text-muted-foreground'}>
            {money(row.outstanding)}
          </span>
        ),
      },
    ],
    [],
  );

  const isFiltered = search.trim() !== '' || show !== 'all';

  return (
    <div className="space-y-3">
      <DataTableToolbar
        search={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        searchPlaceholder="Name, patient number or mobile…"
        filters={
          <DataTableFilter
            label="Show"
            value={show}
            onChange={(value) => {
              setShow(value as Show);
              setPage(1);
            }}
            options={SHOW_OPTIONS}
          />
        }
        isFiltered={isFiltered}
        onReset={() => {
          setSearch('');
          setShow('all');
          setPage(1);
        }}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(row) => row.patientId}
        onRowClick={(row) => onOpen(row.patientId)}
        loading={isLoading}
        noun="patients"
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        sort={sort}
        onSort={(column) => {
          setSort((current) => toggleSort(current, column as CustomerListSort, SORT_DIRECTIONS));
          setPage(1);
        }}
        emptyState={
          error ? (
            <span className="inline-flex items-center gap-2 text-danger-emphasis">
              <AlertTriangle className="w-4 h-4" /> {error}
            </span>
          ) : isFiltered ? (
            'No patient matches.'
          ) : (
            'No patient has a bill here yet. Patients appear once they are billed at the counter.'
          )
        }
      />
    </div>
  );
}
