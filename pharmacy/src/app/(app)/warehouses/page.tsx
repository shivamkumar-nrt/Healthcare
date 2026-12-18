'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Plus, Trash2, Users, Warehouse as WarehouseIcon } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { locationMastersApi, type Warehouse } from '@/lib/pharmacyApi';
import { StaffModal, WarehouseForm } from '@/components/warehouses/WarehouseDialogs';
import { count } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { Notice, buttonClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';

/** The API sends `updatedAt` on every warehouse; the shared type lacks it. */
type Row = Warehouse & { updatedAt?: string };

/**
 * Warehouses — the stores stock is received into and transferred out of.
 *
 * Same shape as the product masters: a list, an add button, an edit dialog.
 * Reading and writing sit under one grant (multi-location), so the screen is
 * either fully usable or explains which permission is missing.
 */
export default function WarehousesPage() {
  const { currentUser, hasAccess, stockSupplyMode } = useRBAC();
  const toast = useToast();
  const canManage = hasAccess('CAN_MANAGE_BRANCHES');

  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [adding, setAdding] = useState(false);
  const [staffFor, setStaffFor] = useState<Warehouse | null>(null);
  const router = useRouter();
  // A row opens its godown: details, inventory, movements and supply.
  const open = (row: Warehouse) => router.push(`/warehouses/${encodeURIComponent(row.id)}`);

  const load = useCallback(async () => {
    if (!canManage) return;
    setIsLoading(true);
    setRows(await locationMastersApi.warehouses(showInactive));
    setIsLoading(false);
  }, [canManage, showInactive]);

  useDebouncedLoadEffect(load, [load], 0);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      [row.name, row.code, row.managerName, row.contactPerson]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [rows, search]);

  const remove = useCallback(
    async (row: Warehouse) => {
      if (!window.confirm(`Remove ${row.name}? It will be hidden from new receipts and transfers.`)) {
        return;
      }
      // Reloaded either way: a refusal (stock still in it) leaves the row as it
      // was, and the list should say so rather than guess.
      await toast.run(() => locationMastersApi.deleteWarehouse(row.id), {
        success: `${row.name} removed.`,
        failure: 'Could not remove it.',
      });
      await load();
    },
    [toast, load],
  );

  const isFiltered = search.trim() !== '' || showInactive;
  const resetFilters = () => {
    setSearch('');
    setShowInactive(false);
  };

  const columns = useMemo<ColumnDef<Row>[]>(
    () => [
      {
        id: 'name',
        header: 'Name',
        meta: { className: 'font-medium text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <Link href={`/warehouses/${encodeURIComponent(row.id)}`} className="hover:underline hover:text-primary">
              {row.name}
            </Link>
            {row.isDefault && <span className="ml-2 text-[11px] uppercase tracking-wide text-info">default</span>}
          </>
        ),
      },
      {
        id: 'code',
        header: 'Code',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.code,
      },
      {
        id: 'branchName',
        header: 'Branch',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.branchName ?? 'Central',
      },
      {
        id: 'managerName',
        header: 'Manager',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.managerName ?? '—'}
            {row.managerPhone && <span className="block text-[11px] tabular-nums">{row.managerPhone}</span>}
          </>
        ),
      },
      {
        id: 'contact',
        header: 'Contact',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.contactPerson ?? '—'}
            {row.phone && <span className="block text-[11px] tabular-nums">{row.phone}</span>}
          </>
        ),
      },
      {
        id: 'stockItemCount',
        header: 'Items in stock',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.stockItemCount),
      },
      {
        id: 'totalStockQty',
        header: 'Units',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.totalStockQty),
      },
      {
        id: 'isActive',
        header: 'Status',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) =>
          row.isActive ? (
            <span className="text-success font-bold">Active</span>
          ) : (
            <span className="text-muted-foreground">Inactive</span>
          ),
      },
      dateModifiedColumn<Row>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.name}`}
            actions={[
              { label: 'Staff posted here', icon: Users, onSelect: () => setStaffFor(row) },
              { label: 'Edit', icon: Pencil, onSelect: () => setEditing(row) },
              {
                label: 'Remove',
                icon: Trash2,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => void remove(row),
                disabled: row.isDefault,
                title: row.isDefault ? 'Make another warehouse the default first' : 'Remove',
              },
            ]}
          />
        ),
      },
    ],
    [remove],
  );

  if (stockSupplyMode !== 'godown') {
    return (
      <Notice tone="info">
        {stockSupplyMode === 'hub'
          ? 'Warehouse management runs a hub: the master pharmacy receives all stock, so there are no godowns.'
          : 'Warehouse management is off: each pharmacy receives its own stock, so there are no godowns.'}{' '}
        Change it under Settings → Warehouse management.
      </Notice>
    );
  }

  if (!canManage) {
    return (
      <PermissionNote>
        {permissionHelp('manage warehouses', currentUser?.role, ['tenant:pharmacy:multi-location'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <WarehouseIcon className="w-5 h-5 text-info" />
            Warehouses
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            The stores stock is received into and sent out from. The default one
            is where a purchase lands when no other is chosen.
          </p>
        </div>
        <button
          onClick={() => setAdding(true)}
          className={buttonClass.primary}
        >
          <Plus className="w-4 h-4" />
          Add a warehouse
        </button>
      </header>

      <DataTableToolbar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search warehouses…"
        filters={
          <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(event) => setShowInactive(event.target.checked)}
            />
            Show inactive
          </label>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={shown}
        getRowId={(row) => row.id}
        onRowClick={open}
        loading={isLoading}
        noun="warehouses"
        defaultSort={{ id: 'updatedAt', desc: true }}
        persistKey="warehouses.list"
        emptyState={rows.length === 0 ? 'No warehouses yet.' : 'Nothing matches that search.'}
      />

      {staffFor && <StaffModal warehouse={staffFor} onClose={() => setStaffFor(null)} />}

      {(adding || editing) && (
        <WarehouseForm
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
