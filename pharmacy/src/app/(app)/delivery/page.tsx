'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Loader2,
  MapPin,
  Package,
  Plus,
  Printer,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { posApi, type PosSale } from '@/lib/pharmacyApi';
import {
  DELIVERY_STATUSES,
  deliveryItemsText,
  salesDeliveryApi,
  type Delivery,
  type DeliveryLog,
} from '@/lib/api/salesDeliveryApi';
import {
  DELIVERY_SORT_DIRECTIONS,
  deliveryStatusTone,
  invoiceNumberOf,
  nextDeliveryMoves,
  sortDeliveries,
  type DeliveryMove,
  type DeliverySortColumn,
} from '@/lib/salesDelivery';
import { count, formatDate, formatDateTime, money, moneyWhole, toNumber, todayIso } from '@/lib/format';
import { toggleSort, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { useTypeahead } from '@/lib/useTypeahead';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import ThermalPrintModal from '@/components/ThermalPrintModal';
import { ShipByCourierModal } from '@/components/shipping/ShippingModals';
import { canShipByCourier, isCourierHeld } from '@/lib/shipping';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  Toggle,
  buttonClass,
  inputClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import {
  errorText,
  KpiTile,
  PageHeader,
  StatusChip,
} from '../sales/invoices/_parts';

/** Courier shipping is parked with the rest of e-commerce. */
const COURIER_SHIPPING_HIDDEN = true;

const DEFAULT_SORT: TableSort<DeliverySortColumn> = { column: 'updated', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...DELIVERY_STATUSES.map((value) => ({ value, label: value })),
];

const MOVE_LABEL: Record<DeliveryMove, string> = {
  Dispatched: 'Dispatch',
  Delivered: 'Delivered',
  Failed: 'Failed',
  Cancelled: 'Cancel',
};

const MOVE_ICON: Record<DeliveryMove, React.ComponentType<{ className?: string }>> = {
  Dispatched: Truck,
  Delivered: CheckCircle2,
  Failed: XCircle,
  Cancelled: Ban,
};

/**
 * Home delivery: every parcel booked against a bill, from booking to the
 * doorstep.
 *
 * A bill is complete when it is raised; this is what happens after. The one
 * question it has to answer at closing time is "what is still out with a
 * rider", so dispatched parcels and the cash riders still carry are the tiles
 * at the top. Moves follow the server's rules - a parcel is dispatched before
 * it is delivered, and a failure needs a reason.
 */
export default function DeliveryPage() {
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  const branchId = activeBranch.branchId ?? undefined;
  const toast = useToast();
  // Every deliveries route takes dispensing:issue (pharmacy-operations.controller.ts).
  const canUse = hasAccess('CAN_CREATE_POS_BILL');

  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  // Newest change first, as on every list; a sort the operator picks is remembered.
  const [sort, setSort] = usePersistentSort('delivery.deliveries', DEFAULT_SORT, DELIVERY_SORT_DIRECTIONS);

  const [log, setLog] = useState<DeliveryLog | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isBooking, setIsBooking] = useState(false);
  const [moving, setMoving] = useState<{ delivery: Delivery; move: DeliveryMove } | null>(null);
  const [printing, setPrinting] = useState<PosSale | null>(null);
  const [shipping, setShipping] = useState<Delivery | null>(null);

  const load = useCallback(async () => {
    if (!canUse) return;
    setIsLoading(true);
    try {
      setLog(await salesDeliveryApi.listDeliveries({ status, search: search.trim(), from, to, branchId }));
      setError(null);
    } catch (err) {
      setLog(null);
      setError(errorText(err, 'The delivery log could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canUse, status, search, from, to, branchId]);

  useDebouncedLoadEffect(load, [load], 300);

  const shown = useMemo(() => sortDeliveries(log?.rows ?? [], sort), [log, sort]);
  const paged = usePagedRows(shown, `${status}|${search.trim()}|${from}|${to}|${branchId ?? ''}`);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as DeliverySortColumn, DELIVERY_SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || status !== '' || from !== '' || to !== '';
  const resetFilters = () => {
    setSearch('');
    setStatus('');
    setFrom('');
    setTo('');
  };

  const openBill = useCallback(
    async (delivery: Delivery) => {
      const sale = await posApi.getSale(delivery.saleId).catch(() => null);
      if (sale) setPrinting(sale);
      else toast.error('The bill for this delivery could not be opened.');
    },
    [toast],
  );

  const columns = useMemo<ColumnDef<Delivery>[]>(
    () => [
      {
        id: 'code',
        header: 'Delivery',
        enableSorting: true,
        meta: { className: 'align-top text-xs tabular-nums' },
        cell: ({ row: { original: delivery } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{delivery.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(delivery.createdAt)}</div>
            {delivery.reorderRequestId && (
              <span
                className="mt-1 inline-block rounded-sm bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold text-primary-emphasis"
                title="The patient asked for this refill to be sent home from the portal."
              >
                Portal refill
              </span>
            )}
          </>
        ),
      },
      {
        id: 'items',
        header: 'Items',
        meta: { className: 'align-top text-xs text-foreground min-w-40 max-w-60', wrap: true },
        cell: ({ row: { original: delivery } }) =>
          delivery.items?.length ? (
            <div className="space-y-0.5" title={deliveryItemsText(delivery.items)}>
              {delivery.items.slice(0, 3).map((item, index) => (
                <div key={`${item.medicineName}-${index}`} className="truncate">
                  {item.medicineName} <span className="text-muted-foreground tabular-nums">× {count(item.qty)}</span>
                </div>
              ))}
              {delivery.items.length > 3 && (
                <div className="text-[11px] text-muted-foreground">+{count(delivery.items.length - 3)} more</div>
              )}
            </div>
          ) : (
            '—'
          ),
      },
      {
        id: 'scheduled',
        header: 'Scheduled',
        enableSorting: true,
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: delivery } }) => (
          <>
            {delivery.scheduledFor ? formatDate(delivery.scheduledFor) : '—'}
            {delivery.scheduledSlot && (
              <div className="text-[11px] text-muted-foreground">{delivery.scheduledSlot}</div>
            )}
          </>
        ),
      },
      {
        id: 'recipient',
        header: 'Recipient',
        enableSorting: true,
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: delivery } }) => (
          <>
            <div className="font-semibold">{delivery.recipientName}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{delivery.recipientPhone ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'address',
        header: 'Address',
        meta: { className: 'align-top text-xs text-foreground min-w-48 max-w-64', wrap: true },
        cell: ({ row: { original: delivery } }) => (
          <>
            <div className="line-clamp-2" title={delivery.address}>
              {delivery.address}
            </div>
            {delivery.pincode && <div className="text-[11px] text-muted-foreground">{delivery.pincode}</div>}
          </>
        ),
      },
      {
        id: 'rider',
        header: 'Rider',
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: delivery } }) => (
          <>
            <div>{delivery.assignedTo ?? '—'}</div>
            <div className="text-[11px] text-muted-foreground">
              {[delivery.courier, delivery.trackingRef].filter(Boolean).join(' • ') || ''}
            </div>
          </>
        ),
      },
      {
        id: 'cod',
        header: 'COD',
        enableSorting: true,
        meta: { align: 'right', className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: delivery } }) => (
          <>
            {delivery.codAmount > 0 ? money(delivery.codAmount) : '—'}
            {delivery.codAmount > 0 && (
              <div className={`text-[11px] ${delivery.codCollected ? 'text-success-emphasis' : 'text-warning-emphasis'}`}>
                {delivery.codCollected ? 'collected' : 'not in yet'}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: delivery } }) => (
          <>
            <StatusChip tone={deliveryStatusTone(delivery.status)}>{delivery.status}</StatusChip>
            {delivery.status === 'Failed' && delivery.failureReason && (
              <div className="text-[11px] text-danger-emphasis mt-0.5 max-w-40 whitespace-normal">
                {delivery.failureReason}
              </div>
            )}
            {delivery.attemptCount > 1 && (
              <div className="text-[11px] text-muted-foreground mt-0.5">
                {count(delivery.attemptCount)} attempts
              </div>
            )}
          </>
        ),
      },
      dateModifiedColumn<Delivery>((delivery) => delivery.updatedAt, { id: 'updated', sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: delivery } }) => {
          // A courier-held parcel moves on the Shipping screen.
          const moves = isCourierHeld(delivery) ? [] : nextDeliveryMoves(delivery.status);
          const moveAction = (move: DeliveryMove) => ({
            label: MOVE_LABEL[move],
            icon: MOVE_ICON[move],
            onSelect: () => setMoving({ delivery, move }),
          });
          return (
            <RowActions
              label={`Actions for ${delivery.code}`}
              actions={[
                ...moves.filter((move) => move !== 'Cancelled').map(moveAction),
                {
                  label: 'Ship by courier',
                  icon: Package,
                  onSelect: () => setShipping(delivery),
                  // Courier shipping is parked with the rest of e-commerce.
                  hidden: COURIER_SHIPPING_HIDDEN || !canShipByCourier(delivery),
                },
                {
                  label: 'View / reprint the bill',
                  icon: Printer,
                  onSelect: () => void openBill(delivery),
                },
                ...moves
                  .filter((move) => move === 'Cancelled')
                  .map((move) => ({ ...moveAction(move), tone: 'danger' as const, separatorBefore: true })),
              ]}
            />
          );
        },
      },
    ],
    [openBill],
  );

  if (!canUse) {
    return (
      <PermissionNote>
        {permissionHelp('manage home deliveries', currentUser?.role, ['tenant:pharmacy.dispensing:issue'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Truck}
        title="Home delivery"
        subtitle="Parcels booked against bills, from booking to the doorstep - and the cash riders still carry."
        actions={
          <button onClick={() => setIsBooking(true)} className={smallButtonClass.primary}>
            <Plus className="w-3.5 h-3.5" /> Book a delivery
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiTile label="Waiting" value={log ? count(log.counts.pending) : '—'} tone="text-info-emphasis" />
        <KpiTile label="Out with a rider" value={log ? count(log.counts.dispatched) : '—'} tone="text-warning-emphasis" />
        <KpiTile label="Delivered" value={log ? count(log.counts.delivered) : '—'} tone="text-success-emphasis" />
        <KpiTile label="Failed" value={log ? count(log.counts.failed) : '—'} tone="text-danger-emphasis" />
        <KpiTile
          label="Cash with riders"
          value={log ? moneyWhole(log.outstandingCod) : '—'}
          tone="text-warning-emphasis"
          hint="Cash on delivery not yet back"
        />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Code, recipient, phone, address, tracking or medicine…"
          filters={
            <>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Scheduled
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(event) => setFrom(event.target.value)}
                  aria-label="Scheduled from"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(event) => setTo(event.target.value)}
                  aria-label="Scheduled to"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <DataTableFilter
                label="Status"
                value={status}
                onChange={setStatus}
                options={STATUS_OPTIONS}
                className="w-full sm:w-36"
              />
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(delivery) => delivery.id}
          loading={isLoading}
          noun="deliveries"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={onSort}
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : isFiltered ? (
              'No delivery matches these filters.'
            ) : (
              'No deliveries booked yet.'
            )
          }
          footerContent={
            (log?.rows.length ?? 0) >= 500 ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the first 500 deliveries - narrow the dates or status to see the rest.
              </p>
            ) : undefined
          }
        />
      </div>

      {isBooking && (
        <BookDeliveryModal
          onClose={() => setIsBooking(false)}
          onSaved={() => {
            setIsBooking(false);
            void load();
          }}
        />
      )}
      {moving && (
        <MoveDeliveryModal
          delivery={moving.delivery}
          move={moving.move}
          onClose={() => setMoving(null)}
          onSaved={() => {
            setMoving(null);
            void load();
          }}
        />
      )}
      {shipping && (
        <ShipByCourierModal
          delivery={shipping}
          onClose={() => setShipping(null)}
          onSaved={() => {
            setShipping(null);
            void load();
          }}
        />
      )}
      <ThermalPrintModal
        isOpen={Boolean(printing)}
        onClose={() => setPrinting(null)}
        sale={printing}
        tenderBreakdown={null}
      />
    </div>
  );
}

const findBills = (term: string) =>
  salesDeliveryApi.listSales({ search: term, kind: 'Sale', limit: 10 }).catch(() => [] as PosSale[]);

function BookDeliveryModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [term, setTerm] = useState('');
  const [sale, setSale] = useState<PosSale | null>(null);
  const [values, setValues] = useState({
    recipientName: '',
    recipientPhone: '',
    address: '',
    pincode: '',
    scheduledFor: todayIso(),
    scheduledSlot: '',
    assignedTo: '',
    courier: '',
    deliveryCharge: '',
    codAmount: '',
    notes: '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const { results, isSearching } = useTypeahead(term, findBills, { enabled: !sale });

  const set = (key: keyof typeof values) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  const pick = (bill: PosSale) => {
    setSale(bill);
    // Filled from the bill, and editable: the parcel may be for someone else.
    setValues((current) => ({
      ...current,
      recipientName: current.recipientName || bill.customerName,
      recipientPhone: current.recipientPhone || bill.customerMobile || '',
      codAmount: current.codAmount || (bill.dueAmount > 0 ? bill.dueAmount.toFixed(2) : ''),
    }));
  };

  const problem = !sale
    ? 'Pick the bill this parcel carries.'
    : !values.recipientName.trim()
      ? 'Say who it is for.'
      : !values.address.trim()
        ? 'Enter the address.'
        : null;

  const save = async () => {
    if (!sale || problem) return;
    const optional = (value: string) => value.trim() || undefined;
    const amount = (value: string) => (value.trim() === '' ? undefined : toNumber(value));
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        salesDeliveryApi.createDelivery({
          saleId: sale.id,
          recipientName: values.recipientName.trim(),
          address: values.address.trim(),
          recipientPhone: optional(values.recipientPhone),
          pincode: optional(values.pincode),
          scheduledFor: optional(values.scheduledFor),
          scheduledSlot: optional(values.scheduledSlot),
          assignedTo: optional(values.assignedTo),
          courier: optional(values.courier),
          deliveryCharge: amount(values.deliveryCharge),
          codAmount: amount(values.codAmount),
          notes: optional(values.notes),
        }),
      { success: (row) => `${row.code} booked.`, failure: 'Could not book the delivery.' },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title="Book a delivery"
      description="One live delivery per bill. The address is copied onto the parcel as it is today."
      icon={Truck}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={Boolean(problem) || isSaving}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Book
          </button>
        </>
      }
    >
      <div className="space-y-5">
        {sale ? (
          <Notice tone="info">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>{invoiceNumberOf(sale)}</strong> &bull; {sale.customerName} &bull; {money(sale.totalAmount)}
                {sale.dueAmount > 0 && ` (${money(sale.dueAmount)} due)`}
              </span>
              <button type="button" onClick={() => setSale(null)} className="text-xs font-semibold text-primary-emphasis">
                Change
              </button>
            </div>
          </Notice>
        ) : (
          <Field label="Bill" required hint="Search by invoice number, customer or mobile.">
            <div className="relative">
              <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                autoFocus
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Find the bill"
                className={`${inputClass} pl-9`}
              />
              {isSearching && (
                <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              )}
            </div>
            {results.length > 0 && (
              <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border">
                {results.map((bill) => (
                  <li key={bill.id}>
                    <button
                      type="button"
                      onClick={() => pick(bill)}
                      className="w-full text-left px-3 py-2 text-[13px] hover:bg-muted flex justify-between gap-2"
                    >
                      <span>
                        <span className="font-semibold text-primary-emphasis">{invoiceNumberOf(bill)}</span>{' '}
                        {bill.customerName}
                        <span className="text-muted-foreground"> &bull; {formatDate(bill.createdAt)}</span>
                      </span>
                      <span className="tabular-nums">{money(bill.totalAmount)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        )}

        <FormGrid columns={2}>
          <Field label="Recipient" required>
            <input value={values.recipientName} onChange={set('recipientName')} maxLength={180} className={inputClass} />
          </Field>
          <Field label="Phone">
            <input value={values.recipientPhone} onChange={set('recipientPhone')} maxLength={20} className={inputClass} />
          </Field>
          <Field label="Address" required span={2}>
            <textarea value={values.address} onChange={set('address')} maxLength={1000} className={textareaClass} />
          </Field>
          <Field label="Pincode">
            <input value={values.pincode} onChange={set('pincode')} maxLength={12} className={inputClass} />
          </Field>
          <Field label="Deliver on">
            <input type="date" value={values.scheduledFor} onChange={set('scheduledFor')} className={inputClass} />
          </Field>
          <Field label="Time slot">
            <input
              value={values.scheduledSlot}
              onChange={set('scheduledSlot')}
              maxLength={120}
              placeholder="Evening, after 6 pm"
              className={inputClass}
            />
          </Field>
          <Field label="Rider">
            <input value={values.assignedTo} onChange={set('assignedTo')} maxLength={120} className={inputClass} />
          </Field>
          <Field label="Courier">
            <input value={values.courier} onChange={set('courier')} maxLength={120} className={inputClass} />
          </Field>
          <Field label="Delivery charge">
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                step="0.01"
                value={values.deliveryCharge}
                onChange={set('deliveryCharge')}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Cash to collect at the door" hint="Out of the shop until the rider is back.">
            <Affix prefix="₹">
              <input
                type="number"
                min={0}
                step="0.01"
                value={values.codAmount}
                onChange={set('codAmount')}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Notes" span={2}>
            <input value={values.notes} onChange={set('notes')} maxLength={1000} className={inputClass} />
          </Field>
        </FormGrid>

        {problem && <Notice tone="muted" icon={MapPin}>{problem}</Notice>}
      </div>
    </Modal>
  );
}

function MoveDeliveryModal({
  delivery,
  move,
  onClose,
  onSaved,
}: {
  delivery: Delivery;
  move: DeliveryMove;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [assignedTo, setAssignedTo] = useState(delivery.assignedTo ?? '');
  const [courier, setCourier] = useState(delivery.courier ?? '');
  const [trackingRef, setTrackingRef] = useState(delivery.trackingRef ?? '');
  const [failureReason, setFailureReason] = useState('');
  const [codCollected, setCodCollected] = useState(delivery.codAmount > 0);
  const [isSaving, setIsSaving] = useState(false);

  const problem = move === 'Failed' && !failureReason.trim() ? 'Say why it did not arrive.' : null;

  const save = async () => {
    if (problem) return;
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        salesDeliveryApi.updateDeliveryStatus(delivery.id, {
          status: move,
          ...(move === 'Dispatched'
            ? {
                assignedTo: assignedTo.trim() || undefined,
                courier: courier.trim() || undefined,
                trackingRef: trackingRef.trim() || undefined,
              }
            : {}),
          ...(move === 'Failed' ? { failureReason: failureReason.trim() } : {}),
          ...(move === 'Delivered' && delivery.codAmount > 0 ? { codCollected } : {}),
        }),
      { success: (row) => `${row.code} is now ${row.status.toLowerCase()}.`, failure: 'Could not update it.' },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  const Icon = MOVE_ICON[move];

  return (
    <Modal
      title={`${MOVE_LABEL[move]} ${delivery.code}`}
      description={`${delivery.recipientName}${delivery.pincode ? ` • ${delivery.pincode}` : ''}`}
      icon={Icon}
      tone={move === 'Failed' || move === 'Cancelled' ? 'danger' : move === 'Delivered' ? 'success' : 'primary'}
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={Boolean(problem) || isSaving}
            className={move === 'Failed' || move === 'Cancelled' ? buttonClass.danger : buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
            {move === 'Cancelled' ? 'Cancel the delivery' : `Mark ${move.toLowerCase()}`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {move === 'Dispatched' && (
          <>
            {delivery.status === 'Failed' && (
              <Notice tone="info">This sends it out again as a fresh attempt.</Notice>
            )}
            <Field label="Rider">
              <input autoFocus value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} maxLength={120} className={inputClass} />
            </Field>
            <Field label="Courier">
              <input value={courier} onChange={(e) => setCourier(e.target.value)} maxLength={120} className={inputClass} />
            </Field>
            <Field label="Tracking reference">
              <input value={trackingRef} onChange={(e) => setTrackingRef(e.target.value)} maxLength={80} className={inputClass} />
            </Field>
          </>
        )}
        {move === 'Delivered' &&
          (delivery.codAmount > 0 ? (
            <Toggle
              label={`${money(delivery.codAmount)} collected at the door`}
              on={codCollected}
              onChange={setCodCollected}
            />
          ) : (
            <p className="text-foreground">Handed over at the address.</p>
          ))}
        {move === 'Failed' && (
          <Field label="Why it did not arrive" required>
            <textarea
              autoFocus
              value={failureReason}
              onChange={(e) => setFailureReason(e.target.value)}
              maxLength={500}
              className={textareaClass}
            />
          </Field>
        )}
        {move === 'Cancelled' && (
          <Notice tone="warning">A cancelled delivery is final. Book a new one if the parcel goes out later.</Notice>
        )}
      </div>
    </Modal>
  );
}
