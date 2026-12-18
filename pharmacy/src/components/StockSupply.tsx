'use client';

import React, { useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  LayoutDashboard,
  Loader2,
  PackageCheck,
  Plus,
  Search,
  Send,
  SendHorizontal,
  Trash2,
  Truck,
  Undo2,
  Wand2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, locationMastersApi, type Medicine, type Warehouse } from '@/lib/pharmacyApi';
import { GODOWNS_GROUP, HUB_TAG, groupBySupplier, supplierLabel } from '@/lib/locationLabels';
import {
  OPEN_REQUISITION_STATUSES,
  supplyApi,
  type DispatchNote,
  type Requisition,
  type RequisitionStatus,
  type SupplyDashboard,
  type SupplySource,
} from '@/lib/api/supplyApi';
import { count, formatDate, formatDateTime, money, showQty, totalInPacks } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useTypeahead } from '@/lib/useTypeahead';
import { permissionHelp } from '@/lib/permissionHelp';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { PermissionNote } from '@/components/PermissionNote';
import {
  Field,
  FormGrid,
  Modal,
  Notice,
  QtyUnit,
  SelectBox,
  buttonClass,
  inputClass,
  labelTextClass,
  smallButtonClass,
} from '@/components/ui/form';

type Tab = 'requisitions' | 'dispatches' | 'dashboard';

const STATUS_TONES: Record<string, string> = {
  Draft: 'bg-muted text-muted-foreground',
  Submitted: 'bg-info/10 text-info',
  Approved: 'bg-primary/10 text-primary',
  'Partially Dispatched': 'bg-warning/15 text-warning-emphasis',
  Fulfilled: 'bg-success/10 text-success-emphasis',
  'In Transit': 'bg-warning/15 text-warning-emphasis',
  Received: 'bg-success/10 text-success-emphasis',
  Cancelled: 'bg-danger/10 text-danger-emphasis',
};

function StatusChip({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONES[status] ?? 'bg-muted text-muted-foreground'}`}
    >
      {status}
    </span>
  );
}

const sourceKey = (source: { type: string; id: string }) => `${source.type}:${source.id}`;

type SupplierNames = { godowns: ReadonlyMap<string, string>; pharmacies: ReadonlyMap<string, string> };
/** A pharmacy that is supplied: by one godown (`warehouseId`) or one hub (`parentPharmacyId`). */
type FedPharmacy = {
  id: string;
  name: string;
  branchId?: string | null;
  warehouseId?: string | null;
  parentPharmacyId?: string | null;
};

/** Godowns and hubs in their own groups, so the two are never confused. */
function sourceOptions(sources: SupplySource[]) {
  const godowns = sources.filter((row) => row.type === 'warehouse');
  const hubs = sources.filter((row) => row.type !== 'warehouse');
  return (
    <>
      {godowns.length > 0 && (
        <optgroup label={GODOWNS_GROUP}>
          {godowns.map((row) => (
            <option key={sourceKey(row)} value={sourceKey(row)}>
              {row.name}
            </option>
          ))}
        </optgroup>
      )}
      {hubs.length > 0 && (
        <optgroup label={HUB_TAG}>
          {hubs.map((row) => (
            <option key={sourceKey(row)} value={sourceKey(row)}>
              {row.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

/** Pharmacies under a heading naming the godown or hub that supplies them. */
function fedPharmacyOptions(pharmacies: FedPharmacy[], names: SupplierNames) {
  return (
    <>
      {groupBySupplier(pharmacies, names).map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.pharmacies.map((pharmacy) => (
            <option key={pharmacy.id} value={pharmacy.id}>
              {pharmacy.name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

/**
 * Internal supply between the clinic's own godowns and pharmacies.
 *
 * A godown is optional. A pharmacy supplied by a godown or a hub pharmacy
 * asks for stock with a requisition; the godown or hub approves it and sends
 * a dispatch note (one carton, many items, batches picked earliest-expiry
 * first); the pharmacy receives it, and anything short is posted as a loss
 * with a note. A pharmacy can also send stock back to its supplier.
 */
export default function StockSupply() {
  const { allCounters, activePharmacyId, currentUser, hasAccess, usesCounters, stockSupplyMode } = useRBAC();
  const toast = useToast();
  const canStock = hasAccess('CAN_MANAGE_STOCK');

  const [tab, setTab] = useState<Tab>('requisitions');
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [dispatches, setDispatches] = useState<DispatchNote[]>([]);
  const [sources, setSources] = useState<SupplySource[]>([]);
  const [statusFilter, setStatusFilter] = useState<'open' | RequisitionStatus | ''>('open');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isRequisitionOpen, setIsRequisitionOpen] = useState(false);
  const [approving, setApproving] = useState<Requisition | null>(null);
  const [receiving, setReceiving] = useState<DispatchNote | null>(null);
  const [pushMode, setPushMode] = useState<'supply' | 'return' | null>(null);

  // The pharmacies this user works at that are supplied by a godown or hub:
  // the ones that can raise a requisition or send stock back.
  const fedCounters = useMemo(
    () => allCounters.filter((counter) => counter.stockMode === 'fed'),
    [allCounters],
  );
  const mySourceKeys = useMemo(() => new Set(sources.map(sourceKey)), [sources]);

  // Names of every godown and pharmacy, so a picker can say where each
  // pharmacy's stock comes from.
  const [godowns, setGodowns] = useState<Warehouse[]>([]);
  const loadGodowns = useCallback(async () => {
    if (stockSupplyMode !== 'godown') {
      setGodowns([]);
      return;
    }
    setGodowns((await locationMastersApi.warehouses()).filter((row) => row.isActive !== false));
  }, [stockSupplyMode]);
  useLoadEffect(loadGodowns, [loadGodowns]);
  const names = useMemo<SupplierNames>(() => {
    const godownNames = new Map(godowns.map((row) => [row.id, row.name] as const));
    for (const source of sources) if (source.type === 'warehouse' && !godownNames.has(source.id)) godownNames.set(source.id, source.name);
    const pharmacies = new Map(allCounters.map((counter) => [counter.id, counter.name] as const));
    for (const source of sources) if (source.type === 'pharmacy' && !pharmacies.has(source.id)) pharmacies.set(source.id, source.name);
    return { godowns: godownNames, pharmacies };
  }, [godowns, sources, allCounters]);
  const myCounterIds = useMemo(() => new Set(allCounters.map((counter) => counter.id)), [allCounters]);

  const load = useCallback(async () => {
    if (!canStock || !usesCounters) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setLoadError(null);
    try {
      const [requisitionRows, dispatchRows, sourceRows] = await Promise.all([
        supplyApi.listRequisitions(
          statusFilter && statusFilter !== 'open' ? { status: statusFilter } : {},
        ),
        supplyApi.listDispatchNotes(),
        supplyApi.sources(),
      ]);
      setRequisitions(
        statusFilter === 'open'
          ? requisitionRows.filter((row) => OPEN_REQUISITION_STATUSES.includes(row.status))
          : requisitionRows,
      );
      setDispatches(dispatchRows);
      setSources(sourceRows);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Supply could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [canStock, usesCounters, statusFilter]);

  useLoadEffect(load, [load]);

  const act = async (action: () => Promise<unknown>, success: string, failure: string) => {
    const done = await toast.run(action, { success, failure });
    if (done !== null) void load();
  };

  const askReason = (question: string) => {
    const reason = window.prompt(question);
    return reason?.trim() ? reason.trim() : null;
  };

  const suggest = async () => {
    const pharmacy =
      fedCounters.find((counter) => counter.id === activePharmacyId) ?? fedCounters[0];
    if (!pharmacy) return;
    const done = await toast.run(() => supplyApi.suggestRequisition(pharmacy.id), {
      success: (result) =>
        result ? `${result.code} drafted from reorder levels.` : 'Nothing is below its reorder level.',
      failure: 'The suggestion was refused.',
    });
    if (done !== null) void load();
  };

  if (!canStock) {
    return (
      <PermissionNote>
        {permissionHelp('raise, send or receive internal stock', currentUser?.role, [
          'tenant:pharmacy.inventory:stock',
        ])}
      </PermissionNote>
    );
  }

  if (usesCounters && stockSupplyMode === 'off') {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Truck className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Warehouse management is off</h2>
        <p className="text-xs text-muted-foreground">
          Each pharmacy receives its own stock, so there is nothing to requisition. Switch on warehouse
          management (Godown or Hub) in Settings to supply pharmacies internally.
        </p>
      </div>
    );
  }

  if (!usesCounters) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Truck className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">This clinic runs a single pharmacy</h2>
        <p className="text-xs text-muted-foreground">
          Internal supply moves stock between pharmacies and godowns. Switch on multiple
          pharmacies in Settings to use it.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-warning/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Truck className="w-5 h-5 text-warning-emphasis" /> Internal supply
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Pharmacies ask their godown or hub with a requisition; the godown or hub dispatches,
            and the pharmacy receives. Shortfalls are posted, not absorbed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {fedCounters.length > 0 && (
            <>
              <button onClick={() => void suggest()} className={buttonClass.secondary}>
                <Wand2 className="w-4 h-4" /> Draft from reorder
              </button>
              <button onClick={() => setPushMode('return')} className={buttonClass.secondary}>
                <Undo2 className="w-4 h-4" /> Return stock
              </button>
              <button onClick={() => setIsRequisitionOpen(true)} className={buttonClass.primary}>
                <Plus className="w-4 h-4 stroke-[2.5]" /> New requisition
              </button>
            </>
          )}
          {sources.length > 0 && (
            <button onClick={() => setPushMode('supply')} className={buttonClass.primary}>
              <Send className="w-4 h-4 stroke-[2.5]" /> Send stock
            </button>
          )}
        </div>
      </div>

      {loadError && <Notice tone="danger">{loadError}</Notice>}

      <div
        role="tablist"
        aria-label="Internal supply"
        className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border overflow-x-auto"
      >
        {(
          [
            { key: 'requisitions', label: 'Requisitions', icon: ClipboardList },
            { key: 'dispatches', label: 'Dispatch notes', icon: Truck },
            { key: 'dashboard', label: 'Supply dashboard', icon: LayoutDashboard },
          ] as const
        ).map((item) => {
          const active = tab === item.key;
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'requisitions' && (
        <RequisitionTable
          rows={requisitions}
          isLoading={isLoading}
          statusFilter={statusFilter}
          onStatusFilter={setStatusFilter}
          onRefresh={() => void load()}
          isRequester={(row) => myCounterIds.has(row.pharmacyId)}
          isSource={(row) =>
            mySourceKeys.has(
              sourceKey({
                type: row.sourceType,
                id: (row.sourceWarehouseId ?? row.sourcePharmacyId) as string,
              }),
            )
          }
          onSubmit={(row) =>
            void act(() => supplyApi.submitRequisition(row.id), `${row.code} submitted.`, 'Submit refused.')
          }
          onApprove={setApproving}
          onDispatch={(row) =>
            void act(
              () => supplyApi.dispatch({ requisitionId: row.id }),
              `Stock for ${row.code} dispatched.`,
              'The dispatch was refused.',
            )
          }
          onCancel={(row) => {
            const reason = askReason(`Why is ${row.code} being cancelled?`);
            if (reason)
              void act(() => supplyApi.cancelRequisition(row.id, reason), `${row.code} cancelled.`, 'Cancel refused.');
          }}
        />
      )}

      {tab === 'dispatches' && (
        <DispatchTable
          rows={dispatches}
          isLoading={isLoading}
          onRefresh={() => void load()}
          isDestination={(row) =>
            row.destinationType === 'pharmacy'
              ? myCounterIds.has(row.destinationPharmacyId as string)
              : mySourceKeys.has(sourceKey({ type: 'warehouse', id: row.destinationWarehouseId as string }))
          }
          isSource={(row) =>
            row.sourceType === 'pharmacy'
              ? myCounterIds.has(row.sourcePharmacyId as string) ||
                mySourceKeys.has(sourceKey({ type: 'pharmacy', id: row.sourcePharmacyId as string }))
              : mySourceKeys.has(sourceKey({ type: 'warehouse', id: row.sourceWarehouseId as string }))
          }
          onReceive={setReceiving}
          onChallan={(row) =>
            void toast.run(() => supplyApi.downloadChallan(row.id, row.code), {
              success: 'Challan downloaded.',
              failure: 'Challan unavailable.',
            })
          }
          onCancel={(row) => {
            const reason = askReason(`Why is ${row.code} being called back?`);
            if (reason)
              void act(
                () => supplyApi.cancelDispatch(row.id, reason),
                `${row.code} called back; the stock is back at ${row.sourceName}.`,
                'Call-back refused.',
              );
          }}
        />
      )}

      {tab === 'dashboard' && <SupplyDashboardTab sources={sources} />}

      {isRequisitionOpen && (
        <RequisitionModal
          pharmacies={fedCounters}
          names={names}
          godowns={godowns}
          defaultPharmacyId={
            fedCounters.some((counter) => counter.id === activePharmacyId) ? activePharmacyId : undefined
          }
          onClose={() => setIsRequisitionOpen(false)}
          onSaved={() => {
            setIsRequisitionOpen(false);
            void load();
          }}
        />
      )}

      {approving && (
        <ApproveModal
          requisition={approving}
          onClose={() => setApproving(null)}
          onSaved={() => {
            setApproving(null);
            void load();
          }}
        />
      )}

      {receiving && (
        <ReceiveModal
          note={receiving}
          onClose={() => setReceiving(null)}
          onSaved={() => {
            setReceiving(null);
            void load();
          }}
        />
      )}

      {pushMode && (
        <PushModal
          mode={pushMode}
          sources={sources}
          fedPharmacies={fedCounters}
          names={names}
          defaultPharmacyId={activePharmacyId}
          onClose={() => setPushMode(null)}
          onSaved={() => {
            setPushMode(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Requisitions
// ---------------------------------------------------------------------------

const REQUISITION_STATUS_OPTIONS = [
  { value: 'open', label: 'Open' },
  { value: '', label: 'All' },
  ...(['Draft', 'Submitted', 'Approved', 'Partially Dispatched', 'Fulfilled', 'Cancelled'] as const).map(
    (status) => ({ value: status, label: status }),
  ),
];

type RequisitionSortColumn = 'createdAt' | 'updatedAt';

const REQUISITION_SORT_DIRECTIONS: SortDirections<RequisitionSortColumn> = {
  createdAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_REQUISITION_SORT: TableSort<RequisitionSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function RequisitionTable({
  rows,
  isLoading,
  statusFilter,
  onStatusFilter,
  onRefresh,
  isRequester,
  isSource,
  onSubmit,
  onApprove,
  onDispatch,
  onCancel,
}: {
  rows: Requisition[];
  isLoading: boolean;
  statusFilter: 'open' | RequisitionStatus | '';
  onStatusFilter: (value: 'open' | RequisitionStatus | '') => void;
  onRefresh: () => void;
  isRequester: (row: Requisition) => boolean;
  isSource: (row: Requisition) => boolean;
  onSubmit: (row: Requisition) => void;
  onApprove: (row: Requisition) => void;
  onDispatch: (row: Requisition) => void;
  onCancel: (row: Requisition) => void;
}) {
  const [sort, setSort] = usePersistentSort(
    'supply.requisitions',
    DEFAULT_REQUISITION_SORT,
    REQUISITION_SORT_DIRECTIONS,
  );
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as RequisitionSortColumn, REQUISITION_SORT_DIRECTIONS));
  const sortedRows = useMemo(
    () =>
      sortByTime(rows, sort, (row, column) =>
        column === 'createdAt' ? row.createdAt : row.updatedAt ?? row.createdAt,
      ),
    [rows, sort],
  );
  const paged = usePagedRows(sortedRows, `${statusFilter}|${sort.column}:${sort.direction}`);
  // The lines behind a requisition - asked, approved, sent, still owed - and
  // its notes, opened from the code or the row menu (the table used to expand
  // the row in place).
  const [viewing, setViewing] = useState<Requisition | null>(null);

  const columns = useMemo<ColumnDef<Requisition>[]>(
    () => [
      {
        id: 'code',
        header: 'Requisition',
        cell: ({ row: { original: row } }) => (
          <>
            <button
              type="button"
              onClick={() => setViewing(row)}
              className="tabular-nums text-warning-emphasis font-bold text-xs hover:underline"
            >
              {row.code}
            </button>
            {row.isAutoDraft && <div className="text-[10px] text-muted-foreground">from reorder levels</div>}
          </>
        ),
      },
      {
        id: 'pharmacy',
        header: 'Pharmacy',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.pharmacyName,
      },
      {
        id: 'source',
        header: 'Asked from',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.sourceName,
      },
      {
        id: 'items',
        header: 'Items',
        meta: { align: 'center', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.itemCount),
      },
      {
        // What was asked, in the packs it is kept in ("12 strips").
        id: 'qty',
        header: 'Qty',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) =>
          row.items?.length
            ? documentQty(row.items, (item) => item.approvedQty ?? item.requestedQty)
            : '—',
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: row } }) => <StatusChip status={row.status} />,
      },
      {
        id: 'createdAt',
        header: 'Raised',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.createdAt),
      },
      dateModifiedColumn<Requisition>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.code}`}
            actions={[
              { label: 'View items', icon: Eye, onSelect: () => setViewing(row) },
              {
                label: 'Submit',
                icon: SendHorizontal,
                onSelect: () => onSubmit(row),
                hidden: !(row.status === 'Draft' && isRequester(row)),
              },
              {
                label: 'Approve',
                icon: CheckCircle2,
                onSelect: () => onApprove(row),
                hidden: !(row.status === 'Submitted' && isSource(row)),
              },
              {
                label: 'Dispatch',
                icon: Send,
                onSelect: () => onDispatch(row),
                hidden: !((row.status === 'Approved' || row.status === 'Partially Dispatched') && isSource(row)),
              },
              {
                label: 'Cancel',
                icon: Ban,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => onCancel(row),
                hidden: !(OPEN_REQUISITION_STATUSES.includes(row.status) && (isRequester(row) || isSource(row))),
              },
            ]}
          />
        ),
      },
    ],
    [isRequester, isSource, onSubmit, onApprove, onDispatch, onCancel],
  );

  return (
    <div className="space-y-3">
      <DataTableToolbar
        filters={
          <>
            <span className="text-xs font-bold text-foreground">Requisitions ({count(rows.length)})</span>
            <DataTableFilter
              label="Filter by status"
              value={statusFilter}
              onChange={(value) => onStatusFilter(value as 'open' | RequisitionStatus | '')}
              options={REQUISITION_STATUS_OPTIONS}
              className="w-full sm:w-56"
            />
          </>
        }
        isFiltered={statusFilter !== 'open'}
        onReset={() => onStatusFilter('open')}
        onRefresh={onRefresh}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={paged.pageRows}
        getRowId={(row) => row.id}
        loading={isLoading}
        loadingText="Loading requisitions…"
        noun="requisitions"
        total={paged.total}
        page={paged.page}
        pageSize={paged.pageSize}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        sort={sort}
        onSort={onSort}
        emptyState="No requisitions here."
      />

      {viewing && <RequisitionItemsModal requisition={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

/** What a requisition asked for and where each line stands. */
function RequisitionItemsModal({ requisition, onClose }: { requisition: Requisition; onClose: () => void }) {
  return (
    <Modal
      title={requisition.code}
      description={`${requisition.pharmacyName} asked ${requisition.sourceName}.`}
      icon={ClipboardList}
      size="md"
      onClose={onClose}
      footer={
        <button type="button" onClick={onClose} className={buttonClass.ghost}>
          Close
        </button>
      }
    >
      <table className="w-full text-xs">
        <thead>
          <tr className="text-muted-foreground">
            <th className="py-1 text-left">Item</th>
            <th className="py-1 text-right">Asked</th>
            <th className="py-1 text-right">Approved</th>
            <th className="py-1 text-right">Sent</th>
            <th className="py-1 text-right">Still owed</th>
          </tr>
        </thead>
        <tbody>
          {requisition.items.map((item) => (
            <tr key={item.id}>
              <td className="py-1 text-foreground">{item.medicineName}</td>
              <td className="py-1 text-right tabular-nums whitespace-nowrap">
                {itemQty(item, item.requestedQty)}
              </td>
              <td className="py-1 text-right tabular-nums whitespace-nowrap">
                {item.approvedQty === null ? '—' : itemQty(item, item.approvedQty)}
              </td>
              <td className="py-1 text-right tabular-nums whitespace-nowrap">
                {itemQty(item, item.dispatchedQty)}
              </td>
              <td className="py-1 text-right tabular-nums font-semibold whitespace-nowrap">
                {itemQty(item, item.remainingQty)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {requisition.notes && <p className="mt-2 text-xs text-muted-foreground">Notes: {requisition.notes}</p>}
      {requisition.cancelReason && (
        <p className="mt-1 text-xs text-danger-emphasis">Cancelled: {requisition.cancelReason}</p>
      )}
    </Modal>
  );
}

interface DraftLine {
  key: string;
  medicineId: string;
  medicineName: string;
  salesUnitLabel?: string | null;
  purchaseUnitLabel?: string | null;
  /** Loose units in one of `qty`: the pack size when asked in packs, else 1. */
  per: number;
  qty: number;
}

/** A line's quantity in loose units, which is what the API counts. */
const looseQty = (line: DraftLine) => line.qty * line.per;

type ItemUnits = { salesUnitLabel?: string | null; purchaseUnitLabel?: string | null; unitsPerPurchaseUnit?: number };

/** A loose count of one item, as the pharmacy shows quantities. */
function itemQty(item: ItemUnits, qty: number): string {
  return showQty(qty, {
    unitsPerPack: item.unitsPerPurchaseUnit,
    packLabel: item.purchaseUnitLabel,
    unitLabel: item.salesUnitLabel,
  });
}

/** A document's quantity: one item's in its own units, several items' as a total in packs. */
function documentQty<T extends ItemUnits & { medicineId: string }>(items: T[], qtyOf: (item: T) => number): string {
  const lines = items.map((item) => ({ ...item, qty: Number(qtyOf(item)) || 0 }));
  return lines.every((line) => line.medicineId === lines[0].medicineId)
    ? itemQty(lines[0], lines.reduce((sum, line) => sum + line.qty, 0))
    : totalInPacks(lines);
}

/**
 * The pack size to count a line in: the item's pack when every quantity on
 * it is whole packs, so "2 strips" is typed as 2. Anything else (an older
 * line asked in loose units, an item sold as bought) stays loose.
 */
function packStep(
  item: { purchaseUnitLabel?: string | null; unitsPerPurchaseUnit?: number },
  ...looseQtys: number[]
): number {
  const per = Math.max(1, Math.trunc(Number(item.unitsPerPurchaseUnit)) || 1);
  return per > 1 && Boolean(item.purchaseUnitLabel?.trim()) && looseQtys.every((qty) => qty % per === 0) ? per : 1;
}

/** A quantity box in packs (or loose units, for `per` 1) that hands back loose units. */
function PackQtyInput({
  loose,
  maxLoose,
  per,
  item,
  label,
  onChange,
}: {
  loose: number;
  maxLoose: number;
  per: number;
  item: { salesUnitLabel?: string | null; purchaseUnitLabel?: string | null };
  label: string;
  onChange: (loose: number) => void;
}) {
  const shown = Math.trunc(loose / per);
  const max = Math.trunc(maxLoose / per);
  return (
    <QtyUnit unit={per > 1 ? item.purchaseUnitLabel : item.salesUnitLabel} qty={shown}>
      <input
        type="number"
        min={0}
        max={max}
        value={shown}
        aria-label={label}
        onChange={(event) => onChange(Math.max(0, Math.min(max, Math.trunc(Number(event.target.value) || 0))) * per)}
        className={`${inputClass} w-24! shrink-0 tabular-nums font-semibold`}
      />
    </QtyUnit>
  );
}

/** Item lines: search the formulary, add, set a quantity. */
function LinesEditor({
  lines,
  onChange,
  searchPharmacyId,
  inPacks: askInPacks = false,
}: {
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  searchPharmacyId?: string;
  /** Ask in the pack the stock is kept in (strips), not loose units. */
  inPacks?: boolean;
}) {
  const [query, setQuery] = useState('');
  const { results } = useTypeahead<Medicine>(query, async (term) => {
    const page = await inventoryApi.searchMedicines(
      term,
      searchPharmacyId ? { pharmacyId: searchPharmacyId } : {},
    );
    return page.data.slice(0, 8);
  });

  const add = (medicine: Medicine) => {
    setQuery('');
    if (lines.some((line) => line.medicineId === medicine.id)) return;
    onChange([
      ...lines,
      {
        key: medicine.id,
        medicineId: medicine.id,
        medicineName: medicine.name,
        salesUnitLabel: medicine.salesUnitLabel,
        purchaseUnitLabel: medicine.purchaseUnitLabel,
        per: askInPacks ? packStep(medicine) : 1,
        qty: 1,
      },
    ]);
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <span className={labelTextClass}>Add item</span>
        <span className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search…"
            aria-label="Search the formulary"
            className={`${inputClass} pl-9`}
          />
        </span>
        {results.length > 0 && query.trim().length >= 2 && (
          <div className="absolute z-10 left-0 right-0 mt-1 bg-card border border-border rounded-xl shadow-2xl divide-y divide-border max-h-48 overflow-y-auto text-[13px]">
            {results.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => add(option)}
                className="w-full text-left px-3 py-2 hover:bg-muted text-foreground truncate"
              >
                {option.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {lines.length === 0 ? (
        <p className="text-xs text-muted-foreground">No items yet.</p>
      ) : (
        <div className="rounded-lg border border-border divide-y divide-border">
          {lines.map((line) => (
            <div key={line.key} className="flex items-center gap-3 px-3 py-2">
              <span className="flex-1 text-[13px] text-foreground truncate">{line.medicineName}</span>
              <span className="shrink-0">
                <QtyUnit unit={line.per > 1 ? line.purchaseUnitLabel : line.salesUnitLabel} qty={line.qty}>
                  <input
                    type="number"
                    min={1}
                    value={line.qty}
                    aria-label={`Quantity of ${line.medicineName}`}
                    onChange={(event) =>
                      onChange(
                        lines.map((row) =>
                          row.key === line.key
                            ? { ...row, qty: Math.max(1, Math.trunc(Number(event.target.value) || 1)) }
                            : row,
                        ),
                      )
                    }
                    className={`${inputClass} w-24! shrink-0 tabular-nums font-semibold`}
                  />
                </QtyUnit>
              </span>
              {line.per > 1 && (
                <span className="shrink-0 w-24 text-[11px] text-muted-foreground tabular-nums">
                  = {showQty(looseQty(line), { unitsPerPack: line.per, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel }, 'loose')}
                </span>
              )}
              <button
                type="button"
                onClick={() => onChange(lines.filter((row) => row.key !== line.key))}
                aria-label={`Remove ${line.medicineName}`}
                className={`${smallButtonClass.secondary} w-8 px-0! text-danger-emphasis`}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RequisitionModal({
  pharmacies,
  names,
  godowns,
  defaultPharmacyId,
  onClose,
  onSaved,
}: {
  pharmacies: FedPharmacy[];
  names: SupplierNames;
  /** Godown mode: every active godown, so any of them may be asked. */
  godowns: readonly Warehouse[];
  defaultPharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [pharmacyId, setPharmacyId] = useState(defaultPharmacyId ?? pharmacies[0]?.id ?? '');
  const pharmacy = pharmacies.find((row) => row.id === pharmacyId) ?? null;
  // The godowns this pharmacy may ask: central ones and its own branch's.
  // Its own supplying godown comes first and is the default.
  const askable = useMemo(
    () =>
      godowns
        .filter((row) => !row.branchId || row.branchId === pharmacy?.branchId)
        .sort((a, b) => Number(b.id === pharmacy?.warehouseId) - Number(a.id === pharmacy?.warehouseId)),
    [godowns, pharmacy],
  );
  const [chosenGodownId, setChosenGodownId] = useState('');
  // Following the pharmacy unless a godown was picked that it may still ask.
  const godownId = askable.some((row) => row.id === chosenGodownId)
    ? chosenGodownId
    : (pharmacy?.warehouseId ?? askable[0]?.id ?? '');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [requiredBy, setRequiredBy] = useState('');
  const [notes, setNotes] = useState('');
  const [submitNow, setSubmitNow] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pharmacyId || lines.length === 0) {
      toast.error('Pick the pharmacy and add at least one item.');
      return;
    }
    setIsSaving(true);
    const done = await toast.run(
      () =>
        supplyApi.createRequisition({
          pharmacyId,
          ...(askable.length > 0 && godownId && godownId !== pharmacy?.warehouseId
            ? { sourceWarehouseId: godownId }
            : {}),
          submit: submitNow,
          requiredBy: requiredBy || undefined,
          notes: notes.trim() || undefined,
          items: lines.map((line) => ({ medicineId: line.medicineId, requestedQty: looseQty(line) })),
        }),
      {
        success: (result) => `${result.code} ${submitNow ? 'sent to ' + result.sourceName : 'saved as a draft'}.`,
        failure: 'The requisition was refused.',
      },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title="New requisition"
      description="Ask the godown or hub that supplies this pharmacy, in the packs it keeps (strips)."
      icon={ClipboardList}
      tone="primary"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : submitNow ? 'Send requisition' : 'Save draft'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        <FormGrid columns={2}>
          <Field
            label="For pharmacy"
            required
            hint={(() => {
              if (askable.length > 0) return undefined;
              const supplier = pharmacy ? supplierLabel(pharmacy, names) : null;
              return supplier ? `Goes to ${supplier}` : undefined;
            })()}
          >
            <SelectBox value={pharmacyId} onChange={setPharmacyId} aria-label="For pharmacy">
              {fedPharmacyOptions(pharmacies, names)}
            </SelectBox>
          </Field>
          {askable.length > 0 && (
            <Field
              label="From godown"
              required
              hint={
                godownId && godownId !== pharmacy?.warehouseId
                  ? 'Not the godown that usually supplies this pharmacy; that godown approves and sends it.'
                  : undefined
              }
            >
              <SelectBox value={godownId} onChange={setChosenGodownId} aria-label="From godown">
                <optgroup label={GODOWNS_GROUP}>
                  {askable.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                      {row.id === pharmacy?.warehouseId ? ' — supplies this pharmacy' : ''}
                      {row.branchId ? ' (branch godown)' : ''}
                    </option>
                  ))}
                </optgroup>
              </SelectBox>
            </Field>
          )}
          <Field label="Needed by">
            <input
              type="date"
              value={requiredBy}
              onChange={(event) => setRequiredBy(event.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </Field>
        </FormGrid>
        <LinesEditor lines={lines} onChange={setLines} inPacks />
        <Field label="Notes">
          <input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} />
        </Field>
        <label className="flex items-center gap-2 text-[13px] text-foreground">
          <input type="checkbox" checked={submitNow} onChange={(event) => setSubmitNow(event.target.checked)} />
          Send now (otherwise saved as a draft)
        </label>
      </form>
    </Modal>
  );
}

function ApproveModal({
  requisition,
  onClose,
  onSaved,
}: {
  requisition: Requisition;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [approved, setApproved] = useState<Record<string, number>>(() =>
    Object.fromEntries(requisition.items.map((item) => [item.id, item.requestedQty])),
  );
  const [isSaving, setIsSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const done = await toast.run(
      () =>
        supplyApi.approveRequisition(
          requisition.id,
          requisition.items.map((item) => ({ itemId: item.id, approvedQty: approved[item.id] ?? 0 })),
        ),
      { success: `${requisition.code} approved.`, failure: 'Approval refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Approve ${requisition.code}`}
      description={`${requisition.pharmacyName} asked ${requisition.sourceName}. Cut a line, or set it to 0, to send less.`}
      icon={ClipboardList}
      tone="primary"
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Approving…' : 'Approve'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-3">
        {requisition.items.map((item) => (
          <div key={item.id} className="flex items-center gap-3">
            <span className="flex-1 text-[13px] text-foreground truncate">
              {item.medicineName}
              <span className="text-muted-foreground">
                {' '}
                · asked {itemQty(item, item.requestedQty)}
              </span>
            </span>
            <span className="shrink-0">
              <PackQtyInput
                loose={approved[item.id] ?? 0}
                maxLoose={item.requestedQty}
                per={packStep(item, item.requestedQty)}
                item={item}
                label={`Approved quantity of ${item.medicineName}`}
                onChange={(value) => setApproved((prev) => ({ ...prev, [item.id]: value }))}
              />
            </span>
          </div>
        ))}
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Dispatch notes
// ---------------------------------------------------------------------------

/** Both supply lists hold every row, so they sort them here - by a time column, newest first by default. */
function sortByTime<Row, Column extends string>(
  rows: readonly Row[],
  sort: TableSort<Column>,
  timeOf: (row: Row, column: Column) => string | null | undefined,
): Row[] {
  const time = (row: Row) => {
    const value = timeOf(row, sort.column);
    return value ? Date.parse(value) || 0 : 0;
  };
  const sign = sort.direction === 'ASC' ? 1 : -1;
  return [...rows].sort((a, b) => sign * (time(a) - time(b)));
}

type DispatchSortColumn = 'dispatchedAt' | 'updatedAt';

const DISPATCH_SORT_DIRECTIONS: SortDirections<DispatchSortColumn> = {
  dispatchedAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_DISPATCH_SORT: TableSort<DispatchSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function DispatchTable({
  rows,
  isLoading,
  onRefresh,
  isDestination,
  isSource,
  onReceive,
  onChallan,
  onCancel,
}: {
  rows: DispatchNote[];
  isLoading: boolean;
  onRefresh: () => void;
  isDestination: (row: DispatchNote) => boolean;
  isSource: (row: DispatchNote) => boolean;
  onReceive: (row: DispatchNote) => void;
  onChallan: (row: DispatchNote) => void;
  onCancel: (row: DispatchNote) => void;
}) {
  const [sort, setSort] = usePersistentSort('supply.dispatches', DEFAULT_DISPATCH_SORT, DISPATCH_SORT_DIRECTIONS);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as DispatchSortColumn, DISPATCH_SORT_DIRECTIONS));
  const sortedRows = useMemo(
    () =>
      sortByTime(rows, sort, (row, column) =>
        column === 'dispatchedAt' ? row.dispatchedAt : row.updatedAt ?? row.dispatchedAt,
      ),
    [rows, sort],
  );
  const paged = usePagedRows(sortedRows, `${sort.column}:${sort.direction}`);

  const columns = useMemo<ColumnDef<DispatchNote>[]>(
    () => [
      {
        id: 'code',
        header: 'Challan',
        cell: ({ row: { original: row } }) => (
          <>
            <div className="tabular-nums text-warning-emphasis font-bold text-xs">{row.code}</div>
            <div className="text-[10px] text-muted-foreground">
              {row.kind === 'return' ? 'return' : row.requisitionCode ?? 'sent without requisition'}
            </div>
            {row.notes && <div className="text-[10px] text-muted-foreground">Notes: {row.notes}</div>}
          </>
        ),
      },
      {
        id: 'source',
        header: 'From',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.sourceName,
      },
      {
        id: 'destination',
        header: 'To',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.destinationName,
      },
      {
        id: 'lines',
        header: 'Lines',
        meta: { align: 'center', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.items.length),
      },
      {
        id: 'totalQty',
        header: 'Qty',
        meta: { align: 'right', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        // Sent, in the packs it is kept in ("5 strips").
        cell: ({ row: { original: row } }) =>
          row.items?.length ? documentQty(row.items, (item) => item.quantity) : count(row.totalQty),
      },
      {
        id: 'totalValue',
        header: 'Value',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => money(row.totalValue),
      },
      {
        id: 'status',
        header: 'Status',
        cell: ({ row: { original: row } }) => <StatusChip status={row.status} />,
      },
      {
        id: 'dispatchedAt',
        header: 'Dispatched',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.dispatchedAt),
      },
      dateModifiedColumn<DispatchNote>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.code}`}
            actions={[
              {
                label: 'Receive',
                icon: PackageCheck,
                onSelect: () => onReceive(row),
                hidden: !(row.status === 'In Transit' && isDestination(row)),
              },
              { label: 'Download challan', icon: Download, onSelect: () => onChallan(row) },
              {
                label: 'Call back',
                icon: Undo2,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => onCancel(row),
                hidden: !(row.status === 'In Transit' && isSource(row)),
              },
            ]}
          />
        ),
      },
    ],
    [isDestination, isSource, onReceive, onChallan, onCancel],
  );

  return (
    <div className="space-y-3">
      <DataTableToolbar
        filters={
          <span className="text-xs font-bold text-foreground">
            Dispatch notes ({count(rows.length)} · {count(rows.filter((row) => row.status === 'In Transit').length)}{' '}
            on the road)
          </span>
        }
        onRefresh={onRefresh}
        isRefreshing={isLoading}
      />

      <DataTable
        columns={columns}
        data={paged.pageRows}
        getRowId={(row) => row.id}
        loading={isLoading}
        loadingText="Loading dispatch notes…"
        noun="dispatch notes"
        total={paged.total}
        page={paged.page}
        pageSize={paged.pageSize}
        onPageChange={paged.setPage}
        onPageSizeChange={paged.setPageSize}
        sort={sort}
        onSort={onSort}
        emptyState="No dispatch notes yet."
      />
    </div>
  );
}

function ReceiveModal({
  note,
  onClose,
  onSaved,
}: {
  note: DispatchNote;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [received, setReceived] = useState<Record<string, number>>(() =>
    Object.fromEntries(note.items.map((item) => [item.id, item.quantity])),
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);

  const shortLines = note.items.filter((item) => (received[item.id] ?? item.quantity) < item.quantity);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const unexplained = shortLines.find((item) => !notes[item.id]?.trim());
    if (unexplained) {
      toast.error(`${unexplained.medicineName} is short. Say what happened before receiving.`);
      return;
    }
    setIsSaving(true);
    const done = await toast.run(
      () =>
        supplyApi.receive(
          note.id,
          note.items.map((item) => ({
            itemId: item.id,
            receivedQty: received[item.id] ?? item.quantity,
            discrepancyNote: notes[item.id]?.trim() || undefined,
          })),
        ),
      { success: `${note.code} received.`, failure: 'The receipt was refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Receive ${note.code}`}
      description={`From ${note.sourceName}. Count what arrived; anything short is posted as a loss.`}
      icon={PackageCheck}
      tone="success"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Receiving…' : 'Confirm receipt'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-3">
        {note.items.map((item) => {
          const qty = received[item.id] ?? item.quantity;
          const short = qty < item.quantity;
          return (
            <div key={item.id} className="space-y-2 rounded-lg border border-border px-3 py-2">
              <div className="flex items-center gap-3">
                <span className="flex-1 text-[13px] text-foreground">
                  {item.medicineName}
                  <span className="block text-[11px] text-muted-foreground tabular-nums">
                    Batch {item.batchNo ?? '—'} · exp {formatDate(item.expiryDate)} · sent{' '}
                    {itemQty(item, item.quantity)}
                  </span>
                </span>
                <span className="shrink-0">
                  <PackQtyInput
                    loose={qty}
                    maxLoose={item.quantity}
                    per={packStep(item, item.quantity)}
                    item={item}
                    label={`Quantity of ${item.medicineName} received`}
                    onChange={(value) => setReceived((prev) => ({ ...prev, [item.id]: value }))}
                  />
                </span>
              </div>
              {short && (
                <input
                  required
                  value={notes[item.id] ?? ''}
                  onChange={(event) => setNotes((prev) => ({ ...prev, [item.id]: event.target.value }))}
                  placeholder={`Short by ${itemQty(item, item.quantity - qty)}: what happened?`}
                  className={`${inputClass} border-danger/50`}
                />
              )}
            </div>
          );
        })}
      </form>
    </Modal>
  );
}

/**
 * Sending stock without a requisition: a godown or hub pushing stock down to
 * a pharmacy it supplies, or a pharmacy sending stock back to its supplier.
 */
function PushModal({
  mode,
  sources,
  fedPharmacies,
  names,
  defaultPharmacyId,
  onClose,
  onSaved,
}: {
  mode: 'supply' | 'return';
  sources: SupplySource[];
  fedPharmacies: FedPharmacy[];
  names: SupplierNames;
  defaultPharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const formId = useId();
  const [sourceValue, setSourceValue] = useState(sources[0] ? sourceKey(sources[0]) : '');
  const [destinations, setDestinations] = useState<Array<{ id: string; name: string }>>([]);
  const [destinationId, setDestinationId] = useState('');
  const [returnFrom, setReturnFrom] = useState(
    fedPharmacies.some((pharmacy) => pharmacy.id === defaultPharmacyId)
      ? (defaultPharmacyId as string)
      : (fedPharmacies[0]?.id ?? ''),
  );
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const source = sources.find((row) => sourceKey(row) === sourceValue) ?? null;

  // The pharmacies a godown or hub may push to are the ones it supplies,
  // which its dashboard already lists.
  const loadDestinations = useCallback(async () => {
    if (mode !== 'supply' || !source) {
      setDestinations([]);
      return;
    }
    const dashboard = await supplyApi.dashboard(source).catch(() => null);
    const rows = (dashboard?.fedPharmacies ?? []).map((row) => ({ id: row.pharmacyId, name: row.pharmacyName }));
    setDestinations(rows);
    setDestinationId((current) => (rows.some((row) => row.id === current) ? current : (rows[0]?.id ?? '')));
  }, [mode, source]);
  useLoadEffect(loadDestinations, [loadDestinations]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lines.length === 0) {
      toast.error('Add at least one item.');
      return;
    }
    const items = lines.map((line) => ({ medicineId: line.medicineId, quantity: looseQty(line) }));
    const body =
      mode === 'return'
        ? { kind: 'return' as const, sourcePharmacyId: returnFrom, items, notes: notes.trim() || undefined }
        : {
            kind: 'supply' as const,
            ...(source?.type === 'warehouse' ? { sourceWarehouseId: source.id } : { sourcePharmacyId: source?.id }),
            destinationPharmacyId: destinationId,
            items,
            notes: notes.trim() || undefined,
          };
    if (mode === 'supply' && (!source || !destinationId)) {
      toast.error('Pick where the stock goes from and to.');
      return;
    }
    if (mode === 'return' && !returnFrom) {
      toast.error('Pick the pharmacy sending stock back.');
      return;
    }
    setIsSaving(true);
    const done = await toast.run(() => supplyApi.dispatch(body), {
      success: (result) => `${result.code} on its way to ${result.destinationName}.`,
      failure: 'The dispatch was refused.',
    });
    setIsSaving(false);
    if (done) onSaved();
  };

  const searchFrom =
    mode === 'return' ? returnFrom : source?.type === 'pharmacy' ? source.id : undefined;

  return (
    <Modal
      title={mode === 'return' ? 'Return stock to supplier' : 'Send stock'}
      description={
        mode === 'return'
          ? 'Send stock back to the godown or hub that supplies this pharmacy.'
          : 'Push stock to a pharmacy this godown or hub supplies. Batches go earliest-expiry first.'
      }
      icon={mode === 'return' ? Undo2 : Send}
      tone="warning"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.ghost}>
            Cancel
          </button>
          <button type="submit" form={formId} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? 'Dispatching…' : 'Dispatch'}
          </button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="space-y-5">
        {mode === 'return' ? (
          <Field
            label="From pharmacy"
            required
            hint={(() => {
              const pharmacy = fedPharmacies.find((row) => row.id === returnFrom);
              const supplier = pharmacy ? supplierLabel(pharmacy, names) : null;
              return supplier ? `Goes back to ${supplier}` : undefined;
            })()}
          >
            <SelectBox value={returnFrom} onChange={setReturnFrom} aria-label="From pharmacy">
              {fedPharmacyOptions(fedPharmacies, names)}
            </SelectBox>
          </Field>
        ) : (
          <FormGrid columns={2}>
            <Field label="From (godown or hub)" required>
              <SelectBox value={sourceValue} onChange={setSourceValue} aria-label="From">
                {sourceOptions(sources)}
              </SelectBox>
            </Field>
            <Field label="To pharmacy" required>
              <SelectBox value={destinationId} onChange={setDestinationId} aria-label="To pharmacy">
                {destinations.length === 0 ? (
                  <option value="">No pharmacy is supplied from here</option>
                ) : (
                  <optgroup
                    label={`Supplied by ${source?.name ?? 'this place'} (${source?.type === 'warehouse' ? 'godown' : 'hub'})`}
                  >
                    {destinations.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </SelectBox>
            </Field>
          </FormGrid>
        )}
        <LinesEditor lines={lines} onChange={setLines} searchPharmacyId={searchFrom} inPacks={mode === 'supply'} />
        <Field label="Notes">
          <input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} />
        </Field>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

function Tile({ label, value, tone = 'text-foreground' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="glass-panel rounded-xl border border-border p-4">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

function SupplyDashboardTab({ sources }: { sources: SupplySource[] }) {
  const [sourceValue, setSourceValue] = useState(sources[0] ? sourceKey(sources[0]) : '');
  const [data, setData] = useState<SupplyDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const source = sources.find((row) => sourceKey(row) === sourceValue) ?? sources[0] ?? null;

  const load = useCallback(async () => {
    if (!source) return;
    setIsLoading(true);
    setError(null);
    try {
      setData(await supplyApi.dashboard(source));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The dashboard could not be loaded.');
    } finally {
      setIsLoading(false);
    }
  }, [source]);
  useLoadEffect(load, [load]);

  if (sources.length === 0) {
    return (
      <Notice tone="info">
        You do not supply other pharmacies from any godown or hub. The dashboard is for the people who do.
      </Notice>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-72">
          <Field label="Godown or hub">
            <SelectBox value={sourceValue} onChange={setSourceValue} aria-label="Godown or hub">
              {sourceOptions(sources)}
            </SelectBox>
          </Field>
        </div>
        {isLoading && <Loader2 className="mb-3 w-4 h-4 animate-spin text-muted-foreground" />}
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      {data && (
        <>
          {/* No units total: strips and bottles of different items add up to nothing. */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Tile label="Items held" value={count(data.itemCount)} />
            <Tile label="Value at cost" value={money(data.totalValue)} />
            <Tile label="Open requisitions" value={count(data.openRequisitionCount)} tone="text-info" />
            <Tile label="On the road" value={count(data.inTransitCount)} tone="text-warning-emphasis" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <DashboardList
              title="Pharmacies supplied from here"
              empty="No pharmacy is supplied from here."
              rows={data.fedPharmacies.map((row) => ({
                key: row.pharmacyId,
                main: row.pharmacyName,
                side:
                  row.belowReorderCount > 0
                    ? `${count(row.belowReorderCount)} item(s) at or below reorder`
                    : 'Stocked',
                warn: row.belowReorderCount > 0,
              }))}
            />
            <DashboardList
              title="Expiring within 90 days"
              empty="Nothing here expires within 90 days."
              rows={data.nearExpiry.map((row) => ({
                key: row.batchId,
                main: `${row.medicineName} · ${row.batchNo}`,
                side: `${itemQty(row, row.qty)} · ${row.daysToExpiry < 0 ? 'expired' : `${row.daysToExpiry} days`}`,
                warn: row.daysToExpiry <= 30,
              }))}
            />
            <DashboardList
              title="To buy from suppliers"
              empty="Nothing here is at or below its reorder level."
              rows={data.purchaseSuggestions.map((row) => ({
                key: row.medicineId,
                main: row.medicineName,
                side: `${itemQty(row, row.onHand)} held · reorder ${itemQty(row, row.reorderLevel)} · buy ${itemQty(row, row.suggestedQty)}`,
                warn: row.onHand === 0,
              }))}
            />
            <DashboardList
              title="Waiting on this godown or hub"
              empty="No requisition is waiting."
              rows={data.openRequisitions.map((row) => ({
                key: row.id,
                main: `${row.code} · ${row.pharmacyName}`,
                side: row.status,
                warn: row.status === 'Submitted',
              }))}
            />
          </div>
        </>
      )}
    </div>
  );
}

function DashboardList({
  title,
  empty,
  rows,
}: {
  title: string;
  empty: string;
  rows: Array<{ key: string; main: string; side: string; warn?: boolean }>;
}) {
  return (
    <div className="glass-panel rounded-2xl overflow-hidden border border-border">
      <div className="px-4 py-3 border-b border-border text-xs font-bold text-foreground">
        {title} ({count(rows.length)})
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y divide-border max-h-72 overflow-y-auto">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center justify-between gap-3 px-4 py-2 text-[13px]">
              <span className="text-foreground truncate">{row.main}</span>
              <span
                className={`shrink-0 tabular-nums text-xs ${row.warn ? 'text-warning-emphasis font-semibold' : 'text-muted-foreground'}`}
              >
                {row.warn && <AlertTriangle className="inline w-3 h-3 mr-1" />}
                {row.side}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
