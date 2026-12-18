'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Banknote,
  Check,
  ExternalLink,
  Loader2,
  Package,
  Pencil,
  Plus,
  Power,
  Trash2,
  Truck,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { count, formatDate, formatDateTime, money } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { sortRows } from '@/lib/stockCare';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import {
  shippingApi,
  type Courier,
  type Shipment,
  type ShipmentList,
  type ShipmentMove,
} from '@/lib/api/shippingApi';
import {
  SHIPMENT_FILTERS,
  SHIPMENT_MOVE_LABEL,
  SHIPMENT_STATUS_LABEL,
  courierFormErrors,
  courierFormValues,
  nextShipmentMoves,
  previewTrackingUrl,
  shipmentQueryFor,
  shipmentStatusTone,
  type CourierFormValues,
  type ShipmentFilter,
} from '@/lib/shipping';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { ShipByCourierModal, ShipmentMoveModal } from '@/components/shipping/ShippingModals';
import { CodRemittancesTab } from '@/components/shipping/CodRemittances';
import { Field, FormGrid, Modal, Notice, Toggle, buttonClass, inputClass, smallButtonClass, textareaClass } from '@/components/ui/form';
import { KpiTile, PageHeader, StatusChip, TabBar, errorText } from '../sales/invoices/_parts';

type Tab = 'shipments' | 'couriers' | 'cod';

/** Shipments are held in full and sorted here, before the page is cut. */
type ShipmentSortColumn = 'code' | 'updatedAt';

const SHIPMENT_SORT_DIRECTIONS: SortDirections<ShipmentSortColumn> = {
  code: 'DESC',
  updatedAt: 'DESC',
};

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const SHIPMENT_DEFAULT_SORT: TableSort<ShipmentSortColumn> = { column: 'updatedAt', direction: 'DESC' };

const shipmentSortKey = (shipment: Shipment, column: ShipmentSortColumn): unknown =>
  column === 'code' ? shipment.code : Date.parse(shipment.updatedAt ?? shipment.createdAt) || null;

/**
 * Courier shipping: parcels handed to a courier, from the AWB to the doorstep
 * or back to the shop, and the courier master behind them.
 *
 * Courier-agnostic - nothing here talks to a courier. The pharmacy books on
 * the courier's own portal, records the AWB, and moves the status as the
 * courier's tracking shows it. What matters at a glance is what is still out
 * and what is late, so those are the tiles and the default filter.
 */
export default function ShippingPage() {
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  const branchId = activeBranch.branchId ?? undefined;
  // Shipments take dispensing:issue, like the delivery log; the courier master
  // is read by dispensing or stock, and changed by stock or multi-location
  // (pharmacy-shipping.controller.ts).
  const canShip = hasAccess('CAN_CREATE_POS_BILL');
  const canReadCouriers = canShip || hasAccess('CAN_MANAGE_STOCK');
  const canManageCouriers = hasAccess('CAN_MANAGE_STOCK') || hasAccess('CAN_MANAGE_BRANCHES');
  // COD remittances are read by the counter, the accountant, or whoever
  // records payments; recording one takes pharmacy.billing:payment
  // (pharmacy-cod-remittance.controller.ts).
  const canRecordRemittance = hasAccess('CAN_RECORD_PAYMENTS');
  const canReadCod = canShip || hasAccess('CAN_VIEW_ACCOUNTING') || canRecordRemittance;
  const [tab, setTab] = useState<Tab>(canShip ? 'shipments' : canReadCouriers ? 'couriers' : 'cod');

  if (!canReadCouriers && !canReadCod) {
    return (
      <PermissionNote>
        {permissionHelp('track courier shipments', currentUser?.role, ['tenant:pharmacy.dispensing:issue'])}
      </PermissionNote>
    );
  }

  const tabs = [
    ...(canShip ? [{ value: 'shipments' as const, label: 'Shipments', icon: Truck }] : []),
    ...(canReadCouriers ? [{ value: 'couriers' as const, label: 'Couriers', icon: Package }] : []),
    ...(canReadCod ? [{ value: 'cod' as const, label: 'COD remittances', icon: Banknote }] : []),
  ];
  const shown: Tab = tabs.some((option) => option.value === tab) ? tab : tabs[0].value;

  return (
    <div className="space-y-5">
      <PageHeader
        icon={Truck}
        title="Shipping"
        subtitle="Parcels handed to a courier - where each one is, what is late, and what came back."
        actions={<TabBar tabs={tabs} value={shown} onChange={setTab} />}
      />
      {shown === 'shipments' ? (
        <ShipmentsTab branchId={branchId} />
      ) : shown === 'cod' ? (
        <CodRemittancesTab branchId={branchId} canRecord={canRecordRemittance} />
      ) : (
        <CouriersTab canManage={canManageCouriers} />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shipments
// ---------------------------------------------------------------------------

function ShipmentsTab({ branchId }: { branchId?: string }) {
  const [filter, setFilter] = useState<ShipmentFilter>('active');
  const [search, setSearch] = useState('');
  const [courierId, setCourierId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [list, setList] = useState<ShipmentList | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isShipping, setIsShipping] = useState(false);
  const [moving, setMoving] = useState<{ shipment: Shipment; move: ShipmentMove } | null>(null);
  const [sort, setSort] = usePersistentSort('shipping.shipments', SHIPMENT_DEFAULT_SORT, SHIPMENT_SORT_DIRECTIONS);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rows, courierRows] = await Promise.all([
        shippingApi.listShipments({
          ...shipmentQueryFor(filter),
          courierId: courierId || undefined,
          search: search.trim() || undefined,
          from: from || undefined,
          to: to || undefined,
          branchId,
        }),
        shippingApi.listCouriers({ includeInactive: true }).catch(() => [] as Courier[]),
      ]);
      setList(rows);
      setCouriers(courierRows);
      setError(null);
    } catch (err) {
      setList(null);
      setError(errorText(err, 'The shipments could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [filter, courierId, search, from, to, branchId]);

  useDebouncedLoadEffect(load, [load], 300);

  const rows = useMemo(
    () => sortRows(list?.rows ?? [], (shipment) => shipmentSortKey(shipment, sort.column), sort.direction),
    [list, sort],
  );
  const paged = usePagedRows(
    rows,
    `${filter}|${courierId}|${search.trim()}|${from}|${to}|${branchId ?? ''}|${sort.column}:${sort.direction}`,
  );
  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as ShipmentSortColumn, SHIPMENT_SORT_DIRECTIONS));
  const counts = list?.counts;
  const out = counts ? counts.booked + counts.in_transit + counts.out_for_delivery : null;

  const courierOptions = useMemo(
    () => [
      { value: '', label: 'Any courier' },
      ...couriers.map((courier) => ({ value: courier.id, label: courier.name })),
    ],
    [couriers],
  );

  const isFiltered = filter !== 'active' || search.trim() !== '' || courierId !== '' || from !== '' || to !== '';
  const resetFilters = () => {
    setFilter('active');
    setSearch('');
    setCourierId('');
    setFrom('');
    setTo('');
  };

  const columns = useMemo<ColumnDef<Shipment>[]>(
    () => [
      {
        id: 'code',
        header: 'Delivery',
        enableSorting: true,
        meta: { className: 'align-top text-xs tabular-nums' },
        cell: ({ row: { original: shipment } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{shipment.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(shipment.createdAt)}</div>
          </>
        ),
      },
      {
        id: 'courier',
        header: 'Courier / AWB',
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: shipment } }) => (
          <>
            <div className="font-semibold">{shipment.courierName ?? '—'}</div>
            {shipment.awbNumber &&
              (shipment.trackingUrl ? (
                <a
                  href={shipment.trackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-primary-emphasis hover:underline tabular-nums"
                  title="Open the courier's tracking page"
                >
                  {shipment.awbNumber} <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <div className="text-[11px] text-muted-foreground tabular-nums">{shipment.awbNumber}</div>
              ))}
          </>
        ),
      },
      {
        id: 'recipient',
        header: 'Recipient',
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: shipment } }) => (
          <>
            <div className="font-semibold">{shipment.recipientName}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {[shipment.recipientPhone, shipment.pincode].filter(Boolean).join(' • ') || '—'}
            </div>
          </>
        ),
      },
      {
        id: 'shipped',
        header: 'Shipped',
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: shipment } }) => (
          <>
            {shipment.shippedAt ? formatDate(shipment.shippedAt) : '—'}
            {shipment.packageCount && shipment.packageCount > 1 && (
              <div className="text-[11px] text-muted-foreground">{count(shipment.packageCount)} packages</div>
            )}
          </>
        ),
      },
      {
        id: 'expected',
        header: 'Expected',
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: shipment } }) => (
          <>
            <span className={shipment.overdue ? 'text-danger-emphasis font-bold' : ''}>
              {shipment.expectedBy ? formatDate(shipment.expectedBy) : '—'}
            </span>
            {shipment.overdue && (
              <div className="flex items-center gap-1 text-[11px] text-danger-emphasis mt-0.5">
                <AlertTriangle className="w-3 h-3" /> overdue
              </div>
            )}
          </>
        ),
      },
      {
        id: 'cod',
        header: 'COD',
        meta: { align: 'right', className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: shipment } }) => (
          <>
            {shipment.codAmount > 0 ? money(shipment.codAmount) : '—'}
            {shipment.codAmount > 0 && shipment.shipmentStatus === 'delivered' && (
              <div
                className={`text-[11px] ${shipment.codCollected ? 'text-success-emphasis' : 'text-warning-emphasis'}`}
              >
                {shipment.codCollected ? 'remitted' : 'with courier'}
              </div>
            )}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: shipment } }) => (
          <>
            <StatusChip tone={shipmentStatusTone(shipment.shipmentStatus)}>
              {shipment.shipmentStatus ? SHIPMENT_STATUS_LABEL[shipment.shipmentStatus] : '—'}
            </StatusChip>
            {(shipment.shipmentStatus === 'rto' || shipment.shipmentStatus === 'lost') &&
              shipment.failureReason && (
                <div className="text-[11px] text-danger-emphasis mt-0.5 max-w-44 whitespace-normal">
                  {shipment.failureReason}
                </div>
              )}
          </>
        ),
      },
      dateModifiedColumn<Shipment>((shipment) => shipment.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: shipment } }) => {
          const moves = nextShipmentMoves(shipment.shipmentStatus);
          // RTO and lost end the parcel's run: set apart, in red.
          const isBad = (move: ShipmentMove) => move === 'rto' || move === 'lost';
          const firstBad = moves.find(isBad);
          return (
            <RowActions
              label={`Actions for ${shipment.code}`}
              actions={[...moves.filter((move) => !isBad(move)), ...moves.filter(isBad)].map((move) => ({
                label: SHIPMENT_MOVE_LABEL[move],
                onSelect: () => setMoving({ shipment, move }),
                ...(isBad(move) ? { tone: 'danger' as const, separatorBefore: move === firstBad } : {}),
              }))}
            />
          );
        },
      },
    ],
    [],
  );

  return (
    <>
      <div className="flex justify-end">
        <button onClick={() => setIsShipping(true)} className={buttonClass.primary}>
          <Plus className="w-4 h-4" /> Ship a parcel
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile label="With couriers" value={out === null ? '—' : count(out)} tone="text-warning-emphasis" />
        <KpiTile
          label="Out for delivery"
          value={counts ? count(counts.out_for_delivery) : '—'}
          tone="text-info-emphasis"
        />
        <KpiTile
          label="Overdue"
          value={counts ? count(counts.overdue) : '—'}
          tone="text-danger-emphasis"
          hint="Past the expected date, still out"
        />
        <KpiTile label="Returned (RTO)" value={counts ? count(counts.rto) : '—'} tone="text-danger-emphasis" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Code, recipient, phone, AWB or pincode…"
          filters={
            <>
              <DataTableFilter
                label="Status"
                value={filter}
                onChange={(value) => setFilter(value as ShipmentFilter)}
                options={SHIPMENT_FILTERS}
              />
              <DataTableFilter
                label="Courier"
                value={courierId}
                onChange={setCourierId}
                options={courierOptions}
              />
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Shipped
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(event) => setFrom(event.target.value)}
                  aria-label="Shipped from"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(event) => setTo(event.target.value)}
                  aria-label="Shipped to"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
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
          getRowId={(shipment) => shipment.id}
          rowClassName={(shipment) => (shipment.overdue ? 'bg-danger/5' : '')}
          loading={isLoading}
          noun="shipments"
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
              'No shipment matches these filters.'
            ) : (
              'Nothing is with a courier right now.'
            )
          }
          footerContent={
            list?.truncated ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest 500 shipments - narrow the dates or status to see the rest.
              </p>
            ) : undefined
          }
        />
      </div>

      {isShipping && (
        <ShipByCourierModal
          onClose={() => setIsShipping(false)}
          onSaved={() => {
            setIsShipping(false);
            void load();
          }}
        />
      )}
      {moving && (
        <ShipmentMoveModal
          shipment={moving.shipment}
          move={moving.move}
          onClose={() => setMoving(null)}
          onSaved={() => {
            setMoving(null);
            void load();
          }}
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Couriers
// ---------------------------------------------------------------------------

function CouriersTab({ canManage }: { canManage: boolean }) {
  const toast = useToast();
  const [couriers, setCouriers] = useState<Courier[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Courier | 'new' | null>(null);
  const [removing, setRemoving] = useState<Courier | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setCouriers(await shippingApi.listCouriers({ includeInactive: true }));
      setError(null);
    } catch (err) {
      setCouriers(null);
      setError(errorText(err, 'The courier list could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useDebouncedLoadEffect(load, [load], 0);

  const toggleActive = useCallback(
    async (courier: Courier) => {
      const saved = await toast.run(() => shippingApi.updateCourier(courier.id, { active: !courier.active }), {
        success: (row) => `${row.name} is ${row.active ? 'on' : 'switched off'}.`,
        failure: 'Could not change it.',
      });
      if (saved) void load();
    },
    [toast, load],
  );

  const rows = couriers ?? [];

  const columns = useMemo<ColumnDef<Courier>[]>(() => {
    const list: ColumnDef<Courier>[] = [
      {
        id: 'name',
        header: 'Courier',
        meta: { className: 'align-top text-xs text-foreground' },
        cell: ({ row: { original: courier } }) => (
          <>
            <div className="font-semibold">{courier.name}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{courier.code}</div>
          </>
        ),
      },
      {
        id: 'trackingUrlTemplate',
        header: 'Tracking link',
        meta: { className: 'align-top max-w-80', wrap: true },
        cell: ({ row: { original: courier } }) => (
          <div className="break-all text-[11px] text-muted-foreground">{courier.trackingUrlTemplate}</div>
        ),
      },
      {
        id: 'contactPhone',
        header: 'Contact',
        meta: { className: 'align-top text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: courier } }) => courier.contactPhone ?? '—',
      },
      {
        id: 'supportsCod',
        header: 'COD',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: courier } }) =>
          courier.supportsCod ? (
            <StatusChip tone="bg-success/15 text-success-emphasis border-success/40">Collects</StatusChip>
          ) : (
            <span className="text-muted-foreground">Prepaid only</span>
          ),
      },
      {
        id: 'active',
        header: 'Status',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: courier } }) => (
          <StatusChip
            tone={
              courier.active
                ? 'bg-success/15 text-success-emphasis border-success/40'
                : 'bg-muted text-muted-foreground border-border'
            }
          >
            {courier.active ? 'Active' : 'Off'}
          </StatusChip>
        ),
      },
      dateModifiedColumn<Courier>((courier) => courier.updatedAt, { sortable: true }),
    ];
    if (canManage) {
      list.push({
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: courier } }) => (
          <RowActions
            label={`Actions for ${courier.name}`}
            actions={[
              { label: 'Edit', icon: Pencil, onSelect: () => setEditing(courier) },
              {
                label: courier.active ? 'Switch off' : 'Switch on',
                icon: Power,
                onSelect: () => void toggleActive(courier),
              },
              {
                label: 'Remove',
                icon: Trash2,
                tone: 'danger',
                separatorBefore: true,
                onSelect: () => setRemoving(courier),
              },
            ]}
          />
        ),
      });
    }
    return list;
  }, [canManage, toggleActive]);

  return (
    <>
      <div className="space-y-3">
        <DataTableToolbar
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            canManage && (
              <button onClick={() => setEditing('new')} className={smallButtonClass.primary}>
                <Plus className="w-3.5 h-3.5" /> Add a courier
              </button>
            )
          }
        />

        <DataTable
          columns={columns}
          data={error ? [] : rows}
          getRowId={(courier) => courier.id}
          rowClassName={(courier) => (courier.active ? '' : 'opacity-60')}
          loading={isLoading}
          noun="couriers"
          defaultSort={{ id: 'updatedAt', desc: true }}
          persistKey="shipping.couriers"
          emptyState={
            error ? (
              <span className="inline-flex items-center gap-2 text-danger-emphasis">
                <AlertTriangle className="w-4 h-4" /> {error}
              </span>
            ) : (
              'No couriers yet. Add the couriers you hand parcels to.'
            )
          }
        />
      </div>

      {editing && (
        <CourierModal
          courier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void load();
          }}
        />
      )}
      {removing && (
        <RemoveCourierModal
          courier={removing}
          onClose={() => setRemoving(null)}
          onSaved={() => {
            setRemoving(null);
            void load();
          }}
        />
      )}
    </>
  );
}

function CourierModal({
  courier,
  onClose,
  onSaved,
}: {
  courier: Courier | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [values, setValues] = useState<CourierFormValues>(() => courierFormValues(courier));
  const [touched, setTouched] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const errors = courierFormErrors(values);
  const hasErrors = Object.keys(errors).length > 0;
  const preview = previewTrackingUrl(values.trackingUrlTemplate, '1234567890');

  const set = (key: 'name' | 'code' | 'trackingUrlTemplate' | 'contactPhone' | 'notes') =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setValues((current) => ({ ...current, [key]: event.target.value }));

  const save = async () => {
    setTouched(true);
    if (hasErrors) return;
    const payload = {
      name: values.name.trim(),
      code: values.code.trim(),
      trackingUrlTemplate: values.trackingUrlTemplate.trim(),
      contactPhone: values.contactPhone.trim() || undefined,
      supportsCod: values.supportsCod,
      active: values.active,
      notes: values.notes.trim() || undefined,
    };
    setIsSaving(true);
    const saved = await toast.run(
      () => (courier ? shippingApi.updateCourier(courier.id, payload) : shippingApi.createCourier(payload)),
      { success: (row) => `${row.name} saved.`, failure: 'Could not save the courier.' },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  const show = (key: keyof CourierFormValues) => (touched ? errors[key] : undefined);

  return (
    <Modal
      title={courier ? `Edit ${courier.name}` : 'Add a courier'}
      description="Nothing here talks to the courier: book on their portal, record the AWB, and the tracking link is built from this template."
      icon={Package}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Save
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label="Name" required hint={show('name')}>
            <input value={values.name} onChange={set('name')} maxLength={120} className={inputClass} />
          </Field>
          <Field label="Code" required hint={show('code') ?? 'Short and unique, e.g. DELHIVERY.'}>
            <input value={values.code} onChange={set('code')} maxLength={40} className={`${inputClass} uppercase`} />
          </Field>
          <Field
            label="Tracking URL template"
            required
            span={2}
            hint={
              show('trackingUrlTemplate') ??
              (preview ? (
                <span className="break-all">Example: {preview}</span>
              ) : (
                'An https address with {awb} where the AWB goes.'
              ))
            }
          >
            <input
              value={values.trackingUrlTemplate}
              onChange={set('trackingUrlTemplate')}
              maxLength={500}
              placeholder="https://www.courier.com/track?awb={awb}"
              className={inputClass}
            />
          </Field>
          <Field label="Contact phone" hint={show('contactPhone')}>
            <input value={values.contactPhone} onChange={set('contactPhone')} maxLength={20} className={inputClass} />
          </Field>
          <div className="flex flex-wrap items-end gap-2">
            <Toggle
              label="Collects cash on delivery"
              on={values.supportsCod}
              onChange={(next) => setValues((current) => ({ ...current, supportsCod: next }))}
            />
            <Toggle
              label="Active"
              on={values.active}
              onChange={(next) => setValues((current) => ({ ...current, active: next }))}
            />
          </div>
          <Field label="Notes" span={2}>
            <textarea value={values.notes} onChange={set('notes')} maxLength={1000} className={textareaClass} />
          </Field>
        </FormGrid>
        {touched && hasErrors && <Notice tone="warning">Fix the highlighted fields.</Notice>}
      </div>
    </Modal>
  );
}

function RemoveCourierModal({
  courier,
  onClose,
  onSaved,
}: {
  courier: Courier;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [isSaving, setIsSaving] = useState(false);

  const remove = async () => {
    if (!window.confirm(`Remove ${courier.name} from couriers?`)) return;
    setIsSaving(true);
    const done = await toast.run(() => shippingApi.deleteCourier(courier.id), {
      success: `${courier.name} removed.`,
      failure: 'Could not remove it.',
    });
    setIsSaving(false);
    if (done) onSaved();
  };

  return (
    <Modal
      title={`Remove ${courier.name}?`}
      icon={Trash2}
      tone="danger"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button type="button" onClick={() => void remove()} disabled={isSaving} className={buttonClass.danger}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
            Remove
          </button>
        </>
      }
    >
      <Notice tone="warning">
        Past shipments keep the courier&rsquo;s name. A courier still holding parcels cannot be removed - switch it off
        instead.
      </Notice>
    </Modal>
  );
}
