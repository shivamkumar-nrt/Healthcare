'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import {
  BookOpen,
  Lock,
  Pencil,
  Plus,
  ShoppingBag,
  Trash2,
  Users,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { purchaseApi, Supplier } from '@/lib/pharmacyApi';
import { count, formatDate } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { pageCount } from '@/lib/pagination';
import { usePageState } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { buttonClass } from '@/components/ui/form';
import SupplierModal from '@/components/SupplierModal';
import { sortParam, toggleSort } from '@/lib/tableSort';
import type { SortDirections, TableSort } from '@/lib/tableSort';

/**
 * The columns a header click can sort by — exactly the ones the API declares
 * sortable, so a click can never come back as a 400.
 */
type SupplierSortColumn = 'name' | 'code' | 'status' | 'totalOrders' | 'lastOrderDate' | 'updatedAt';

const SUPPLIER_SORT_DIRECTIONS: SortDirections<SupplierSortColumn> = {
  name: 'ASC',
  code: 'ASC',
  status: 'ASC',
  totalOrders: 'DESC',
  lastOrderDate: 'DESC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const DEFAULT_SORT: TableSort<SupplierSortColumn> = { column: 'updatedAt', direction: 'DESC' };

/** What the Status filter offers - the API filters on `status` exactly. */
const STATUS_OPTIONS = [
  { value: 'all', label: 'All statuses' },
  { value: 'Active', label: 'Active' },
  { value: 'Inactive', label: 'Inactive' },
] as const;

/**
 * The distributor directory.
 *
 * Kept here rather than inside purchase entry because a supplier outlives any
 * one invoice: their GSTIN and drug licence are what make a purchase claimable,
 * and they need somewhere to be corrected.
 */
export default function SuppliersPage() {
  // `useSearchParams` needs a Suspense boundary in Next 16.
  return (
    <Suspense fallback={null}>
      <SuppliersScreen />
    </Suspense>
  );
}

function SuppliersScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canManage = hasAccess('CAN_EDIT_PURCHASE_PTR');
  // Buyers read the directory; adding, editing and removing a supplier take
  // stock, and a purchase-only role was refused at every Save.
  const canEdit = hasAccess('CAN_MANAGE_STOCK');
  const editHelp = permissionHelp('add, edit or remove suppliers', currentUser?.role, [
    'tenant:pharmacy.inventory:stock',
  ]);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [total, setTotal] = useState(0);
  const searchParams = useSearchParams();
  // Opened from the top bar's search with `?search=`: start there, and take a
  // new one when it changes while this screen is open.
  const urlSearch = searchParams.get('search') ?? '';
  const [search, setSearch] = useState(urlSearch);
  const [seenUrlSearch, setSeenUrlSearch] = useState(urlSearch);
  if (urlSearch !== seenUrlSearch) {
    setSeenUrlSearch(urlSearch);
    setSearch(urlSearch);
  }
  const [status, setStatus] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [sort, setSort] = usePersistentSort('suppliers', DEFAULT_SORT, SUPPLIER_SORT_DIRECTIONS);

  // Paged and sorted on the server: the directory was cut at 60 with no way to
  // the 61st, and sorting only the page in hand would order 25 rows out of 300
  // while the header claimed the whole table was sorted.
  const {
    page: pageNo,
    pageSize,
    setPage,
    setPageSize,
  } = usePageState(`${search.trim()}|${status}|${sortParam(sort)}`);

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const page = await purchaseApi.listSuppliers({
      limit: pageSize,
      page: pageNo,
      sortBy: sortParam(sort),
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(status !== 'all' ? { 'filter.status': status } : {}),
    });
    // A removal emptied the last page: step back to the page that has rows.
    const lastPage = pageCount(page.meta.totalItems, pageSize);
    if (page.data.length === 0 && pageNo > lastPage) {
      setPage(lastPage);
      return;
    }
    setSuppliers(page.data);
    setTotal(page.meta.totalItems);
    setIsLoading(false);
  }, [canManage, search, status, sort, pageNo, pageSize, setPage]);

  useDebouncedLoadEffect(load, [load], 300);

  const sortBy = (column: string) =>
    setSort((current) =>
      toggleSort(current, column as SupplierSortColumn, SUPPLIER_SORT_DIRECTIONS),
    );

  const isFiltered = search.trim() !== '' || status !== 'all';
  const resetFilters = () => {
    setSearch('');
    setStatus('all');
  };

  const remove = useCallback(
    async (supplier: Supplier) => {
      if (!window.confirm(`Remove ${supplier.name} from the directory?`)) return;
      const done = await toast.run(() => purchaseApi.deleteSupplier(supplier.id), {
        success: `${supplier.name} removed.`,
        failure: 'Could not remove the supplier.',
      });
      if (done !== null) void load();
    },
    [toast, load],
  );

  const columns = useMemo<ColumnDef<Supplier>[]>(
    () => [
      {
        id: 'name',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'align-top' },
        cell: ({ row: { original: supplier } }) => (
          <>
            {/* The supplier's account: bills, payments and what is owed. */}
            <Link href={`/suppliers/${supplier.id}`} className="font-semibold text-foreground hover:text-primary-emphasis hover:underline">
              {supplier.name}
            </Link>
            <div className="text-xs text-muted-foreground tabular-nums">
              {supplier.code}
              {supplier.contactPerson ? ` • ${supplier.contactPerson}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'contact',
        header: 'Contact',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: supplier } }) => (
          <>
            <div className="text-foreground tabular-nums">{supplier.phone ?? '—'}</div>
            <div
              className="text-muted-foreground truncate max-w-[11rem]"
              title={supplier.email ?? undefined}
            >
              {supplier.email ?? '—'}
            </div>
          </>
        ),
      },
      // The two widest columns give way first on a narrow screen, so the
      // table stays readable without sideways scrolling.
      {
        id: 'address',
        header: 'Address',
        meta: {
          headerClassName: 'hidden xl:table-cell',
          className: 'align-top text-xs text-muted-foreground hidden xl:table-cell min-w-[11rem] max-w-[13rem]',
          wrap: true,
        },
        // The clamp goes on a block child: `inline-block` on the cell
        // overrides the -webkit-box display that line-clamp needs.
        cell: ({ row: { original: supplier } }) => (
          <div className="line-clamp-2" title={supplier.address ?? undefined}>
            {supplier.address ?? '—'}
          </div>
        ),
      },
      // What makes a purchase from this distributor claimable: the GSTIN for
      // the input credit, the licence for the drug inspector.
      {
        id: 'gstin',
        header: 'GSTIN / drug licence',
        meta: { className: 'align-top text-xs tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: supplier } }) => (
          <>
            <div className="text-foreground">{supplier.gstin ?? '—'}</div>
            <div className="text-muted-foreground">DL {supplier.drugLicense ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'paymentTerms',
        header: 'Payment terms',
        meta: {
          headerClassName: 'hidden lg:table-cell',
          className: 'align-top text-xs text-muted-foreground hidden lg:table-cell',
        },
        cell: ({ row: { original: supplier } }) => supplier.paymentTerms ?? '—',
      },
      {
        id: 'totalOrders',
        header: 'Orders',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top tabular-nums text-foreground' },
        cell: ({ row: { original: supplier } }) => count(supplier.totalOrders),
      },
      {
        id: 'lastOrderDate',
        header: 'Last order',
        enableSorting: true,
        meta: { className: 'align-top text-xs text-muted-foreground tabular-nums whitespace-nowrap' },
        cell: ({ row: { original: supplier } }) => formatDate(supplier.lastOrderDate),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: supplier } }) => (
          <span
            className={`px-2 py-0.5 text-[11px] font-bold rounded border ${
              supplier.status === 'Active'
                ? 'bg-primary/10 text-primary-emphasis border-primary/30'
                : 'bg-muted text-muted-foreground border-border'
            }`}
          >
            {supplier.status}
          </span>
        ),
      },
      dateModifiedColumn<Supplier>((supplier) => supplier.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: supplier } }) => (
          <RowActions
            label={`Actions for ${supplier.name}`}
            actions={[
              {
                label: 'Edit',
                icon: Pencil,
                onSelect: () => setEditing(supplier),
                hidden: !canEdit,
              },
              {
                label: 'Account',
                icon: BookOpen,
                href: `/suppliers/${supplier.id}`,
                title: `Bills, payments and what is owed to ${supplier.name}`,
              },
              { label: 'Order', icon: ShoppingBag, href: '/purchase', title: `Buy from ${supplier.name}` },
              {
                label: 'Remove',
                icon: Trash2,
                tone: 'danger',
                separatorBefore: true,
                title: 'Remove from the directory',
                onSelect: () => void remove(supplier),
                hidden: !canEdit,
              },
            ]}
          />
        ),
      },
    ],
    [canEdit, remove],
  );

  if (!canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Suppliers are not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 glass-panel p-5 rounded-2xl">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 text-primary-emphasis" /> Distributor directory
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Wholesalers, their GSTIN and drug licences, and what has been bought from each.
          </p>
        </div>

        <button
          onClick={() => setIsCreating(true)}
          disabled={!canEdit}
          title={canEdit ? undefined : editHelp}
          className={buttonClass.primary}
        >
          {canEdit ? <Plus className="w-4 h-4 stroke-[2.5]" /> : <Lock className="w-4 h-4" />} Add supplier
        </button>
      </div>

      {!canEdit && <PermissionNote>{editHelp}</PermissionNote>}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search suppliers…"
          filters={
            <DataTableFilter
              label="Status"
              value={status}
              onChange={setStatus}
              options={STATUS_OPTIONS}
            />
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={suppliers}
          getRowId={(supplier) => supplier.id}
          loading={isLoading}
          noun="suppliers"
          total={total}
          page={pageNo}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          sort={sort}
          onSort={sortBy}
          emptyState={
            isFiltered
              ? search.trim()
                ? `No supplier matches “${search.trim()}”.`
                : 'No supplier matches these filters.'
              : 'No suppliers in the directory yet.'
          }
        />
      </div>

      {canEdit && (isCreating || editing) && (
        <SupplierModal
          supplier={editing}
          onClose={() => {
            setIsCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setIsCreating(false);
            setEditing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
