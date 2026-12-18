'use client';

import React, { useCallback, useId, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import {
  ArrowLeftRight,
  Ban,
  Download,
  Lock,
  PackageCheck,
  Search,
  Send,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  FefoOverrideReason,
  inventoryApi,
  Medicine,
  MedicineBatch,
  operationsApi,
  StockTransferRow,
  transferSourceName,
} from '@/lib/pharmacyApi';
import { countOf, formatDateTime, showQty } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { apiGetSafe } from '@/lib/http';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { PermissionNote } from '@/components/PermissionNote';
import { FefoReasonField } from '@/components/FefoReasonField';
import {
  Field,
  FormGrid,
  Modal,
  QtyUnit,
  SelectBox,
  buttonClass,
  inputClass,
  labelTextClass,
} from '@/components/ui/form';
import { soonerExpiringInList } from '@/lib/posCounter';
import { permissionHelp } from '@/lib/permissionHelp';
import { useTypeahead } from '@/lib/useTypeahead';
import { usesInternalSupply } from '@/lib/stockSupplyMode';

/** The API returns the stored transfer, `updatedAt` included. */
type TransferRow = StockTransferRow & { updatedAt?: string };

/** A transfer's loose count, as the pharmacy shows quantities. */
function transferQty(
  quantity: number,
  unit: { salesUnitLabel?: string | null; purchaseUnitLabel?: string | null; unitsPerPurchaseUnit?: number } | null | undefined,
): string {
  return showQty(quantity, {
    unitsPerPack: unit?.unitsPerPurchaseUnit,
    packLabel: unit?.purchaseUnitLabel,
    unitLabel: unit?.salesUnitLabel,
  });
}

/** The in-transit list holds every row, so it sorts them here. */
type TransferSortColumn = 'dispatchedAt' | 'updatedAt';

const TRANSFER_SORT_DIRECTIONS: SortDirections<TransferSortColumn> = {
  dispatchedAt: 'DESC',
  updatedAt: 'DESC',
};

const DEFAULT_TRANSFER_SORT: TableSort<TransferSortColumn> = { column: 'updatedAt', direction: 'DESC' };

function sortTransfers(rows: readonly TransferRow[], sort: TableSort<TransferSortColumn>): TransferRow[] {
  const time = (value?: string | null) => (value ? Date.parse(value) || 0 : 0);
  const key = (row: TransferRow) =>
    sort.column === 'dispatchedAt' ? time(row.dispatchedAt) : time(row.updatedAt ?? row.dispatchedAt);
  const sign = sort.direction === 'ASC' ? 1 : -1;
  return [...rows].sort((a, b) => sign * (key(a) - key(b)));
}

/**
 * Stock moving between pharmacy locations.
 *
 * A transfer is two events, not one: it leaves here, and later it arrives
 * there. Between them the stock is in transit and belongs to neither shelf,
 * which is why receiving is a separate act — and why a short receipt is posted
 * as a loss rather than quietly reconciled away.
 */
export default function StockTransfer() {
  const { allCounters, activePharmacyId, currentUser, hasAccess, usesCounters, stockSupplyMode } =
    useRBAC();
  const toast = useToast();
  // With a godown or hub, pharmacies are supplied through Internal Supply and
  // the server refuses a transfer between pharmacies; what is already on the
  // road can still be received or called back here.
  const suppliedInternally = usesInternalSupply(stockSupplyMode);
  const canTransfer = hasAccess('CAN_MANAGE_BRANCHES');
  // Dispatching takes multi-location; the in-transit list, receiving,
  // cancelling and the challan take stock. A dispatch-only role opened this
  // screen to a 403 on the list.
  const canHandleArrivals = hasAccess('CAN_MANAGE_STOCK');
  const arrivalsHelp = permissionHelp(
    'see, receive or cancel transfers in transit',
    currentUser?.role,
    ['tenant:pharmacy.inventory:stock'],
  );

  const [rows, setRows] = useState<TransferRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDispatchOpen, setIsDispatchOpen] = useState(false);
  const [receiving, setReceiving] = useState<TransferRow | null>(null);

  // Stock leaves from a counter this user works at - any of their branches,
  // not only the one open - and may go to any counter in the clinic: sending
  // stock to another branch is what a transfer is for.
  const sources = allCounters.map((counter) => ({ id: counter.id, name: counter.name }));
  const [destinations, setDestinations] = useState<Array<{ id: string; name: string }>>([]);
  // Godowns by name, so "From" never offers a nameless "Warehouse".
  const [godowns, setGodowns] = useState<Array<{ id: string; name: string }>>([]);

  const loadDestinations = useCallback(async () => {
    // A single-pharmacy clinic has no counters to send to; asking is a 400.
    if (!canTransfer || !usesCounters) return;
    const rows = await operationsApi.listPharmacies();
    const clinicWide = rows
      .filter((row) => row.isActive !== false && typeof row.id === 'string')
      .map((row) => ({ id: String(row.id), name: String(row.name ?? row.code ?? 'Unnamed pharmacy') }));
    setDestinations(clinicWide);
    // Godowns are a source only when warehouse management runs godowns.
    const godownRows =
      stockSupplyMode === 'godown'
        ? await apiGetSafe<Array<{ id: string; name: string }>>('/pharmacy/warehouses/options', [])
        : [];
    setGodowns(godownRows.map((row) => ({ id: row.id, name: row.name })));
  }, [canTransfer, usesCounters, stockSupplyMode]);

  useLoadEffect(loadDestinations, [loadDestinations]);

  const load = useCallback(async () => {
    if (!canTransfer || !canHandleArrivals || !usesCounters) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const inTransit = await operationsApi.inTransitTransfers({});
    setRows(inTransit as TransferRow[]);
    setIsLoading(false);
  }, [canTransfer, canHandleArrivals, usesCounters]);

  useLoadEffect(load, [load]);

  const [sort, setSort] = usePersistentSort('transfers.inTransit', DEFAULT_TRANSFER_SORT, TRANSFER_SORT_DIRECTIONS);
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as TransferSortColumn, TRANSFER_SORT_DIRECTIONS));
  const sortedRows = useMemo(() => sortTransfers(rows, sort), [rows, sort]);
  const paged = usePagedRows(sortedRows, `${sort.column}:${sort.direction}`);

  const cancel = useCallback(
    async (row: TransferRow) => {
      const reason = window.prompt('Why is this transfer being cancelled?');
      if (!reason?.trim()) return;
      const done = await toast.run(
        () => operationsApi.cancelTransfer(row.id, { reason: reason.trim() }),
        { success: `${row.code} cancelled and returned to the source.`, failure: 'Cancel refused.' },
      );
      if (done !== null) void load();
    },
    [toast, load],
  );

  const columns = useMemo<ColumnDef<TransferRow>[]>(
    () => [
      {
        id: 'code',
        header: 'Challan',
        meta: { className: 'tabular-nums text-warning-emphasis font-bold text-xs' },
        cell: ({ row: { original: row } }) => row.code,
      },
      {
        id: 'from',
        header: 'From',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => transferSourceName(row),
      },
      {
        id: 'to',
        header: 'To',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.destinationPharmacy?.name ?? '—',
      },
      {
        id: 'item',
        header: 'Item & batch',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground font-semibold">{row.medicine?.name ?? '—'}</div>
            <div className="text-primary-emphasis tabular-nums text-[11px]">{row.batch?.batchNo ?? '—'}</div>
            {/* The reason given at dispatch, for whoever receives it. */}
            {row.reason && (
              <div className="text-[11px] text-muted-foreground max-w-56 truncate" title={row.reason}>
                Reason: {row.reason}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'quantity',
        header: 'Qty',
        meta: { align: 'center', className: 'tabular-nums font-bold text-foreground whitespace-nowrap' },
        cell: ({ row: { original: row } }) => transferQty(row.quantity, row),
      },
      {
        id: 'dispatchedAt',
        header: 'Dispatched',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDateTime(row.dispatchedAt),
      },
      dateModifiedColumn<TransferRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.code}`}
            actions={[
              { label: 'Receive', icon: PackageCheck, onSelect: () => setReceiving(row) },
              {
                label: 'Download challan',
                icon: Download,
                onSelect: () =>
                  void toast.run(() => operationsApi.downloadChallan(row.id, row.code), {
                    success: 'Challan downloaded.',
                    failure: 'Challan unavailable.',
                  }),
              },
              {
                label: 'Cancel',
                icon: Ban,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => void cancel(row),
              },
            ]}
          />
        ),
      },
    ],
    [toast, cancel],
  );

  if (!canTransfer) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Transfers are not part of your role</h2>
        <p className="text-xs text-muted-foreground">
          Multi-location rights are needed to move stock between pharmacies.
        </p>
      </div>
    );
  }

  // Transfers move stock between counters; a clinic running one pharmacy has
  // none until multiple pharmacies is switched on in Settings.
  if (!usesCounters) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <ArrowLeftRight className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">This clinic runs a single pharmacy</h2>
        <p className="text-xs text-muted-foreground">
          Stock transfers move stock between pharmacies. Switch on multiple pharmacies and add
          them in the EMR (Pharmacies page) to use them.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-panel p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-warning/30">
        <div>
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <ArrowLeftRight className="w-5 h-5 text-warning-emphasis" /> Inter-pharmacy stock transfers
          </h1>
          <p className="text-xs text-muted-foreground mt-1">
            Dispatch against a delivery challan, then acknowledge what actually arrived. Shortfalls
            are posted, not absorbed.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!suppliedInternally && (
            <button
              onClick={() => setIsDispatchOpen(true)}
              className={buttonClass.primary}
            >
              <Send className="w-4 h-4 stroke-[2.5]" /> Dispatch stock
            </button>
          )}
        </div>
      </div>

      {suppliedInternally && (
        <PermissionNote>
          Warehouse management runs a {stockSupplyMode === 'hub' ? 'hub' : 'godown'}, so pharmacies get their
          stock from it through{' '}
          <Link href="/supply" className="font-bold underline">
            Internal Supply
          </Link>{' '}
          rather than by transfer between pharmacies. Transfers already on the road can still be received or
          called back below.
        </PermissionNote>
      )}

      {!canHandleArrivals && <PermissionNote>{arrivalsHelp}</PermissionNote>}

      <div className="space-y-3">
        <DataTableToolbar
          filters={
            <span className="text-xs font-bold text-foreground">In transit ({countOf(rows.length, 'transfer')})</span>
          }
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.id}
          loading={isLoading}
          loadingText="Loading transfers…"
          noun="transfers"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            canHandleArrivals ? 'Nothing is in transit.' : 'Transfers in transit are not shown to your role.'
          }
        />
      </div>

      {isDispatchOpen && (
        <DispatchModal
          godowns={godowns}
          sources={sources}
          destinations={destinations.length > 0 ? destinations : sources}
          sourcePharmacyId={activePharmacyId}
          onClose={() => setIsDispatchOpen(false)}
          onSaved={() => {
            setIsDispatchOpen(false);
            void load();
          }}
        />
      )}

      {receiving && canHandleArrivals && (
        <ReceiveModal
          transfer={receiving}
          onClose={() => setReceiving(null)}
          onSaved={() => {
            setReceiving(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function DispatchModal({
  godowns,
  sources,
  destinations,
  sourcePharmacyId,
  onClose,
  onSaved,
}: {
  godowns: Array<{ id: string; name: string }>;
  sources: Array<{ id: string; name: string }>;
  destinations: Array<{ id: string; name: string }>;
  sourcePharmacyId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  // `pharmacy:<id>` or `warehouse:<id>`: the place the stock leaves from.
  const [sourceValue, setSourceValue] = useState(
    sourcePharmacyId
      ? `pharmacy:${sourcePharmacyId}`
      : godowns[0]
        ? `warehouse:${godowns[0].id}`
        : sources[0]
          ? `pharmacy:${sources[0].id}`
          : '',
  );
  const [sourceType, sourceId] = sourceValue.split(':') as ['pharmacy' | 'warehouse' | '', string];
  const source = sourceType === 'pharmacy' ? sourceId : '';
  const sourceWarehouseId = sourceType === 'warehouse' ? sourceId : '';
  const sourceScope: Record<string, string> = source
    ? { pharmacyId: source }
    : sourceWarehouseId
      ? { warehouseId: sourceWarehouseId }
      : {};
  const [destination, setDestination] = useState('');
  const [query, setQuery] = useState('');
  const [medicine, setMedicine] = useState<Medicine | null>(null);
  const [batches, setBatches] = useState<MedicineBatch[]>([]);
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [fefoReason, setFefoReason] = useState<FefoOverrideReason | ''>('');
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  // Sending a batch other than the earliest-expiring one is an override the
  // API takes only with a reason.
  const skipped = medicine && batchId ? soonerExpiringInList(medicine.id, batches, batchId) : 0;

  const { results: matches } = useTypeahead<Medicine>(
    query,
    async (term) => {
      const page = await inventoryApi.searchMedicines(term, sourceScope);
      return page.data.slice(0, 8);
    },
    { enabled: medicine === null },
  );

  const pick = async (selected: Medicine) => {
    setMedicine(selected);
    setQuery(selected.name);
    const list = await inventoryApi.listBatches(selected.id, { sellableOnly: true, ...sourceScope });
    setBatches(list);
    setBatchId(list[0]?.id ?? '');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!sourceValue) {
      toast.error('Pick where the stock leaves from.');
      return;
    }
    if (!destination || !medicine) {
      toast.error('Pick a destination and an item.');
      return;
    }
    if (destination === source) {
      toast.error('Source and destination cannot be the same counter.');
      return;
    }
    if (skipped > 0 && !fefoReason) {
      toast.error('Say why this batch goes before one expiring sooner.');
      return;
    }

    setIsSaving(true);
    const done = await toast.run(
      () =>
        operationsApi.dispatchTransfer({
          medicineId: medicine.id,
          sourcePharmacyId: source || undefined,
          sourceWarehouseId: sourceWarehouseId || undefined,
          destinationPharmacyId: destination,
          batchId: batchId || undefined,
          fefoOverrideReason: skipped > 0 && fefoReason ? fefoReason : undefined,
          quantity,
          reason: reason.trim() || undefined,
        }),
      { success: 'Stock dispatched and now in transit.', failure: 'The dispatch was refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title="Dispatch stock"
      description="The stock is in transit until the other pharmacy receives it."
      icon={Send}
      tone="warning"
      size="md"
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
        <FormGrid columns={2}>
          <Field label="From">
            <SelectBox
              value={sourceValue}
              onChange={(value) => {
                setSourceValue(value);
                // Stock and batches belong to the old source; start the item again.
                setMedicine(null);
                setQuery('');
                setBatches([]);
                setBatchId('');
              }}
            >
              {godowns.length > 0 && (
                <optgroup label="Godowns">
                  {godowns.map((godown) => (
                    <option key={godown.id} value={`warehouse:${godown.id}`}>
                      {godown.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Pharmacies">
                {sources.map((location) => (
                  <option key={location.id} value={`pharmacy:${location.id}`}>
                    {location.name}
                  </option>
                ))}
              </optgroup>
            </SelectBox>
          </Field>

          <Field label="To" required>
            <SelectBox required value={destination} onChange={(value) => setDestination(value)}>
              <option value="">Select…</option>
              {destinations
                .filter((location) => location.id !== source)
                .map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
            </SelectBox>
          </Field>
        </FormGrid>

        <div className="relative">
          <span className={labelTextClass}>
            Item
            <span className="text-danger-emphasis" aria-hidden="true">
              *
            </span>
          </span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setMedicine(null);
              }}
              placeholder="Search…"
              aria-label="Search the formulary"
              className={`${inputClass} pl-9`}
            />
          </span>
          {matches.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-card border border-border rounded-xl shadow-2xl divide-y divide-border max-h-48 overflow-y-auto text-[13px]">
              {matches.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => void pick(option)}
                  className="w-full text-left px-3 py-2 hover:bg-muted text-foreground truncate"
                >
                  {option.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <FormGrid columns={2}>
          <Field label="Batch">
            <SelectBox value={batchId} onChange={(value) => setBatchId(value)}>
              <option value="">FEFO picks</option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.batchNo} ({transferQty(batch.availableQty, {
                    salesUnitLabel: batch.salesUnitLabel ?? medicine?.salesUnitLabel,
                    purchaseUnitLabel: medicine?.purchaseUnitLabel,
                    unitsPerPurchaseUnit: medicine?.unitsPerPurchaseUnit,
                  })})
                </option>
              ))}
            </SelectBox>
          </Field>

          <Field label="Quantity" required>
            <QtyUnit
              unit={batches.find((batch) => batch.id === batchId)?.salesUnitLabel ?? medicine?.salesUnitLabel}
              qty={quantity}
            >
              <input
                required
                type="number"
                min={1}
                value={quantity}
                onChange={(event) => setQuantity(Math.max(1, Number(event.target.value) || 1))}
                className={`${inputClass} tabular-nums font-semibold`}
              />
            </QtyUnit>
          </Field>
        </FormGrid>

        {skipped > 0 && (
          <FefoReasonField
            batchLabel={batches.find((batch) => batch.id === batchId)?.batchNo ?? ''}
            skipped={skipped}
            value={fefoReason}
            onChange={setFefoReason}
          />
        )}

        <Field label="Reason">
          <input
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. shortage at the other pharmacy"
            className={inputClass}
          />
        </Field>
      </form>
    </Modal>
  );
}

function ReceiveModal({
  transfer,
  onClose,
  onSaved,
}: {
  transfer: TransferRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [receivedQty, setReceivedQty] = useState(transfer.quantity);
  const [discrepancyNote, setDiscrepancyNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const formId = useId();

  const short = receivedQty < transfer.quantity;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (short && !discrepancyNote.trim()) {
      toast.error('A short receipt needs a note — the missing units are posted as a loss.');
      return;
    }
    setIsSaving(true);
    const done = await toast.run(
      () =>
        operationsApi.receiveTransfer(transfer.id, {
          receivedQty,
          discrepancyNote: discrepancyNote.trim() || undefined,
        }),
      { success: `${transfer.code} received.`, failure: 'The receipt was refused.' },
    );
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Receive ${transfer.code}`}
      description={
        <>
          {transfer.medicine?.name} &bull; batch {transfer.batch?.batchNo} &bull;{' '}
          {transferQty(transfer.quantity, transfer)} dispatched.
          {transfer.reason && <> Reason: {transfer.reason}</>}
        </>
      }
      icon={PackageCheck}
      tone="success"
      size="sm"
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
      <form id={formId} onSubmit={submit} className="space-y-5">
        <Field label="Quantity received">
          <QtyUnit unit={transfer.salesUnitLabel} qty={receivedQty}>
            <input
              type="number"
              min={0}
              max={transfer.quantity}
              value={receivedQty}
              onChange={(event) =>
                setReceivedQty(
                  Math.max(0, Math.min(transfer.quantity, Number(event.target.value) || 0)),
                )
              }
              className={`${inputClass} tabular-nums font-semibold`}
            />
          </QtyUnit>
        </Field>

        {short && (
          <Field
            label={
              <span className="text-danger-emphasis">
                Short by {transferQty(transfer.quantity - receivedQty, transfer)} — explain
              </span>
            }
            required
          >
            <input
              required
              value={discrepancyNote}
              onChange={(event) => setDiscrepancyNote(event.target.value)}
              placeholder="Carton damaged in transit…"
              className={`${inputClass} border-danger/50`}
            />
          </Field>
        )}
      </form>
    </Modal>
  );
}
