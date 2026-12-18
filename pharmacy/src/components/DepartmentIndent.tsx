'use client';

import React, { useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ClipboardList,
  Layers,
  Lock,
  PackageCheck,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  DepartmentStore,
  Indent,
  IndentItem,
  inventoryApi,
  Medicine,
  operationsApi,
} from '@/lib/pharmacyApi';
import { count, formatDate, formatDateTime, showQty, todayIso, type QtyUnits } from '@/lib/format';
import { useTypeahead } from '@/lib/useTypeahead';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { PermissionNote } from '@/components/PermissionNote';
import {
  Field,
  FormGrid,
  Modal,
  QtyUnit,
  SelectBox,
  buttonClass,
  compactInputClass,
  inputClass,
  labelTextClass,
  smallButtonClass,
} from '@/components/ui/form';
import { permissionHelp } from '@/lib/permissionHelp';

/** The list's rows: the API returns the stored indent, `updatedAt` included. */
type IndentRow = Indent & { updatedAt?: string };

/** The columns the indent list sorts by; it holds every row, so it sorts them here. */
type IndentSortColumn = 'indent' | 'updatedAt';

const INDENT_SORT_DIRECTIONS: SortDirections<IndentSortColumn> = {
  indent: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_INDENT_SORT: TableSort<IndentSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function sortIndents(indents: readonly IndentRow[], sort: TableSort<IndentSortColumn>): IndentRow[] {
  const time = (value?: string | null) => (value ? Date.parse(value) || 0 : 0);
  const key = (indent: IndentRow) =>
    sort.column === 'indent' ? time(indent.requestedAt) : time(indent.updatedAt ?? indent.requestedAt);
  const sign = sort.direction === 'ASC' ? 1 : -1;
  return [...indents].sort((a, b) => sign * (key(a) - key(b)));
}

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...['Draft', 'Submitted', 'Approved', 'Partially Issued', 'Issued', 'Cancelled'].map((status) => ({
    value: status,
    label: status,
  })),
];

const STATUS_TONE: Record<string, string> = {
  Draft: 'bg-muted text-foreground border-border',
  Submitted: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Approved: 'bg-primary/20 text-primary-emphasis border-primary/40',
  'Partially Issued': 'bg-info/20 text-info-emphasis border-info/40',
  Issued: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-danger/20 text-danger-emphasis border-danger/40',
};

/** What an indent line's quantities count: its loose unit and the pack holding it. */
function itemUnits(item: IndentItem): QtyUnits {
  return { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel };
}

interface DraftLine {
  key: string;
  medicineId: string;
  medicineName: string;
  /** What `qty` counts — the medicine's loose unit ("Tablet"). */
  salesUnitLabel?: string | null;
  qty: number;
}

/**
 * Stock moving from the pharmacy to a treatment room.
 *
 * This is not a sale: nothing is billed and no GST arises. The room asks, the
 * pharmacy issues, and what the room actually used is recorded against the
 * procedure — which is the only way the procedure's true cost is known.
 */
/** The most indents `GET pharmacy/indents` returns in one call. */
const INDENT_LIST_LIMIT = 200;

export default function DepartmentIndent() {
  const { activePharmacyId, activeBranch, currentUser, hasAccess } = useRBAC();
  // What the API enforces: stock or dispensing reads the list, and only
  // dispensing raises and issues. Gating both on inventory rights showed an
  // expiry-only role a page of 403s and a stock role buttons it could not use.
  const canManage = hasAccess('CAN_VIEW_STOCK_OPERATIONS');
  const canIssue = hasAccess('CAN_ISSUE_STOCK');
  const issueHelp = permissionHelp('raise or issue indents', currentUser?.role, [
    'tenant:pharmacy.dispensing:issue',
  ]);

  const [indents, setIndents] = useState<IndentRow[]>([]);
  const [stores, setStores] = useState<DepartmentStore[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [issuing, setIssuing] = useState<Indent | null>(null);

  const load = useCallback(async () => {
    if (!canManage) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const [indentRows, storeRows] = await Promise.all([
      operationsApi.listIndents({
        limit: INDENT_LIST_LIMIT,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
      }),
      operationsApi.listDepartmentStores(),
    ]);
    setIndents(indentRows);
    setStores(storeRows);
    setIsLoading(false);
  }, [canManage, statusFilter, activeBranch.branchId]);

  useLoadEffect(load, [load]);

  const [sort, setSort] = usePersistentSort('indents.list', DEFAULT_INDENT_SORT, INDENT_SORT_DIRECTIONS);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as IndentSortColumn, INDENT_SORT_DIRECTIONS));
  const sortedIndents = useMemo(() => sortIndents(indents, sort), [indents, sort]);
  const paged = usePagedRows(
    sortedIndents,
    `${statusFilter}|${activeBranch.branchId ?? ''}|${sort.column}:${sort.direction}`,
  );

  const storeName = useCallback(
    (indent: Indent) =>
      indent.departmentStore?.name ??
      stores.find((store) => store.id === indent.departmentStoreId)?.name ??
      '—',
    [stores],
  );

  const openCount = useMemo(
    () => indents.filter((indent) => indent.status !== 'Issued' && indent.status !== 'Cancelled').length,
    [indents],
  );
  const issuedUnits = useMemo(
    () =>
      indents.reduce(
        (sum, indent) => sum + indent.items.reduce((lines, item) => lines + item.issuedQty, 0),
        0,
      ),
    [indents],
  );

  const columns = useMemo<ColumnDef<IndentRow>[]>(
    () => [
      {
        id: 'indent',
        header: 'Indent',
        enableSorting: true,
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: indent } }) => (
          <>
            <div className="text-primary-emphasis font-bold text-xs">{indent.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(indent.requestedAt)}</div>
          </>
        ),
      },
      {
        id: 'departmentStore',
        header: 'Department store',
        cell: ({ row: { original: indent } }) => (
          <>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-muted text-foreground border border-border">
              {storeName(indent)}
            </span>
            {indent.requiredBy && (
              <div className="text-[11px] text-muted-foreground mt-0.5">
                Needed by {formatDate(indent.requiredBy)}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'purpose',
        header: 'Purpose',
        meta: { wrap: true, className: 'text-xs text-foreground' },
        cell: ({ row: { original: indent } }) => indent.purpose ?? '—',
      },
      {
        id: 'items',
        header: 'Items',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: indent } }) =>
          indent.items.map((item) => (
            <div key={item.id} className="text-foreground">
              {item.medicineName}
              <span className="text-muted-foreground tabular-nums">
                {' '}
                — {showQty(item.issuedQty, itemUnits(item))}/{showQty(item.requestedQty, itemUnits(item))}
              </span>
            </div>
          )),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center' },
        cell: ({ row: { original: indent } }) => (
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-black ${
              STATUS_TONE[indent.status] ?? 'bg-muted text-foreground border-border'
            }`}
          >
            {indent.status}
          </span>
        ),
      },
      dateModifiedColumn<IndentRow>((indent) => indent.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: indent } }) =>
          canIssue && ['Submitted', 'Approved', 'Partially Issued'].includes(indent.status) ? (
            <button onClick={() => setIssuing(indent)} className={smallButtonClass.primary}>
              Issue stock
            </button>
          ) : (
            <span className="text-[11px] text-muted-foreground">—</span>
          ),
      },
    ],
    [canIssue, storeName],
  );

  if (!canManage) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Indents are not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          {permissionHelp('see indents', currentUser?.role, [
            'tenant:pharmacy.inventory:stock',
            'tenant:pharmacy.dispensing:issue',
          ])}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-primary/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Layers className="w-5 h-5 text-primary-emphasis" /> Department indents &amp; internal issue
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Consumables issued to treatment rooms — costed to the procedure, never billed to the
            patient at the counter.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setIsCreateOpen(true)}
            disabled={!canIssue}
            title={canIssue ? undefined : issueHelp}
            className={buttonClass.primary}
          >
            {canIssue ? <Plus className="w-4 h-4 stroke-[2.5]" /> : <Lock className="w-4 h-4" />} Raise indent
          </button>
        </div>
      </div>

      {!canIssue && <PermissionNote>{issueHelp}</PermissionNote>}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-card p-4 rounded-xl border border-border">
          <span className="text-xs font-semibold text-muted-foreground">Open indents</span>
          <div className="text-2xl font-bold text-foreground mt-1">{count(openCount)}</div>
        </div>
        <div className="glass-card p-4 rounded-xl border border-border">
          <span className="text-xs font-semibold text-muted-foreground">Units issued</span>
          <div className="text-2xl font-bold text-primary-emphasis mt-1">{count(issuedUnits)}</div>
        </div>
        <div className="glass-card p-4 rounded-xl border border-border">
          <span className="text-xs font-semibold text-muted-foreground">Department stores</span>
          <div className="text-2xl font-bold text-success-emphasis mt-1">{count(stores.length)}</div>
        </div>
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <DataTableFilter
              label="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUS_OPTIONS}
            />
          }
          isFiltered={statusFilter !== ''}
          onReset={() => setStatusFilter('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(indent) => indent.id}
          loading={isLoading}
          loadingText="Loading indents…"
          noun="indents"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState="No indents raised yet."
          footerContent={
            indents.length >= INDENT_LIST_LIMIT ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest {count(INDENT_LIST_LIMIT)} indents — filter by status to see older
                ones.
              </p>
            ) : undefined
          }
        />
      </div>

      {isCreateOpen && canIssue && (
        <CreateIndentModal
          stores={stores}
          pharmacyId={activePharmacyId}
          onClose={() => setIsCreateOpen(false)}
          onSaved={() => {
            setIsCreateOpen(false);
            void load();
          }}
        />
      )}

      {issuing && canIssue && (
        <IssueIndentModal
          indent={issuing}
          pharmacyId={activePharmacyId}
          onClose={() => setIssuing(null)}
          onSaved={() => {
            setIssuing(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function CreateIndentModal({
  stores,
  pharmacyId,
  onClose,
  onSaved,
}: {
  stores: DepartmentStore[];
  pharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [departmentStoreId, setDepartmentStoreId] = useState(stores[0]?.id ?? '');
  const [purpose, setPurpose] = useState('');
  const [requiredBy, setRequiredBy] = useState(todayIso());
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [query, setQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  // Clearing the box clears the list: results are derived from the term, not
  // held in state that has to be reset by hand.
  const { results: matches } = useTypeahead<Medicine>(query, async (term) => {
    const page = await inventoryApi.searchMedicines(term, pharmacyId ? { pharmacyId } : {});
    return page.data.slice(0, 8);
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!departmentStoreId) {
      toast.error('Pick the department store making the request.');
      return;
    }
    if (lines.length === 0) {
      toast.error('Add at least one item.');
      return;
    }

    setIsSaving(true);
    const created = await toast.run(
      () =>
        operationsApi.createIndent({
          departmentStoreId,
          sourcePharmacyId: pharmacyId,
          purpose: purpose.trim() || undefined,
          requiredBy: requiredBy || undefined,
          submit: true,
          items: lines.map((line) => ({ medicineId: line.medicineId, qty: line.qty })),
        }),
      { success: (indent) => `Indent ${indent.code} raised.`, failure: 'Could not raise the indent.' },
    );
    setIsSaving(false);
    if (created) onSaved();
  };

  return (
    <Modal
      title="Raise a department indent"
      description="Stock for a treatment room — issued, not billed."
      icon={ClipboardList}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Submitting…' : 'Submit indent'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Department store" required>
            <SelectBox
              required
              value={departmentStoreId}
              onChange={(value) => setDepartmentStoreId(value)}
            >
              <option value="">Select…</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </SelectBox>
          </Field>

          <Field label="Needed by">
            <input
              type="date"
              value={requiredBy}
              onChange={(event) => setRequiredBy(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>

        <Field label="Purpose">
          <input
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
            placeholder="e.g. MNRF list for tomorrow"
            className={inputClass}
          />
        </Field>

        <div className="relative">
          <span className={labelTextClass}>Add items</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search the formulary…"
              aria-label="Search the formulary"
              className={`${inputClass} pl-9`}
            />
          </span>
          {matches.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-card border border-border rounded-xl shadow-2xl divide-y divide-border max-h-48 overflow-y-auto text-[13px]">
              {matches.map((medicine) => (
                <button
                  key={medicine.id}
                  type="button"
                  onClick={() => {
                    setLines((prev) => [
                      ...prev,
                      {
                        key: `${medicine.id}-${Date.now()}`,
                        medicineId: medicine.id,
                        medicineName: medicine.name,
                        salesUnitLabel: medicine.salesUnitLabel,
                        qty: 1,
                      },
                    ]);
                    setQuery('');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-muted flex justify-between gap-2"
                >
                  <span className="text-foreground truncate">{medicine.name}</span>
                  <span className="text-muted-foreground tabular-nums shrink-0 whitespace-nowrap">
                    {showQty(medicine.stockQty, {
                      unitsPerPack: medicine.unitsPerPurchaseUnit,
                      packLabel: medicine.purchaseUnitLabel,
                      unitLabel: medicine.salesUnitLabel,
                    })}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {lines.length > 0 && (
          <div className="space-y-1.5">
            {lines.map((line) => (
              <div
                key={line.key}
                className="flex items-center gap-2 bg-muted/40 border border-border rounded-lg px-3 py-1.5 text-[13px]"
              >
                <span className="flex-1 text-foreground truncate">{line.medicineName}</span>
                <span className="w-28 shrink-0">
                  <QtyUnit unit={line.salesUnitLabel} qty={line.qty}>
                    <input
                      type="number"
                      min={1}
                      value={line.qty}
                      onChange={(event) =>
                        setLines((prev) =>
                          prev.map((row) =>
                            row.key === line.key
                              ? { ...row, qty: Math.max(1, Number(event.target.value) || 1) }
                              : row,
                          ),
                        )
                      }
                      aria-label={`Quantity for ${line.medicineName}`}
                      className={`${compactInputClass} w-20! text-center tabular-nums`}
                    />
                  </QtyUnit>
                </span>
                <button
                  type="button"
                  aria-label="Remove"
                  onClick={() => setLines((prev) => prev.filter((row) => row.key !== line.key))}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-danger-emphasis hover:bg-danger/10"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </form>
    </Modal>
  );
}

function IssueIndentModal({
  indent,
  pharmacyId,
  onClose,
  onSaved,
}: {
  indent: Indent;
  pharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [quantities, setQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      indent.items.map((item) => [item.id, Math.max(0, item.requestedQty - item.issuedQty)]),
    ),
  );
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const items = Object.entries(quantities)
      .filter(([, qty]) => qty > 0)
      .map(([indentItemId, qty]) => ({ indentItemId, qty }));

    if (items.length === 0) {
      toast.error('Nothing to issue.');
      return;
    }

    setIsSaving(true);
    const done = await toast.run(
      () => operationsApi.issueIndent(indent.id, { sourcePharmacyId: pharmacyId, items }),
      { success: 'Stock issued to the department.', failure: 'The issue was refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Issue against ${indent.code}`}
      description="FEFO picks the batch unless the shelf says otherwise."
      icon={PackageCheck}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Issuing…' : 'Issue stock'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-2">
        {indent.items.map((item) => {
          const outstanding = Math.max(0, item.requestedQty - item.issuedQty);
          return (
            <div
              key={item.id}
              className="flex items-center gap-3 bg-muted/40 border border-border rounded-lg px-3 py-2"
            >
              <div className="flex-1 min-w-0">
                <div className="text-foreground font-semibold truncate">{item.medicineName}</div>
                <div className="text-xs text-muted-foreground tabular-nums">
                  requested {showQty(item.requestedQty, itemUnits(item))} &bull; issued{' '}
                  {showQty(item.issuedQty, itemUnits(item))} &bull;
                  outstanding {showQty(outstanding, itemUnits(item))}
                </div>
              </div>
              <span className="w-28 shrink-0">
                <QtyUnit unit={item.salesUnitLabel} qty={quantities[item.id] ?? 0}>
                  <input
                    type="number"
                    min={0}
                    max={outstanding}
                    value={quantities[item.id] ?? 0}
                    onChange={(event) =>
                      setQuantities((prev) => ({
                        ...prev,
                        [item.id]: Math.max(0, Math.min(outstanding, Number(event.target.value) || 0)),
                      }))
                    }
                    aria-label={`Issue quantity for ${item.medicineName}`}
                    className={`${compactInputClass} w-20! text-center tabular-nums font-semibold text-primary-emphasis`}
                  />
                </QtyUnit>
              </span>
            </div>
          );
        })}
      </form>
    </Modal>
  );
}
