'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Link2,
  Loader2,
  PackageCheck,
  PackageOpen,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { inventoryApi, POS_PAYMENT_METHODS, type Medicine, type PosPaymentMethod, type PosSale } from '@/lib/pharmacyApi';
import { RESERVATION_STATUSES, salesDeliveryApi, type Reservation } from '@/lib/api/salesDeliveryApi';
import {
  holdSummary,
  holdTimeLeft,
  isHolding,
  RESERVATION_SORT_DIRECTIONS,
  reservationActions,
  reservationAmountDue,
  reservationLines,
  reservationStatusTone,
  searchReservations,
  sortReservations,
  type ReservationSortColumn,
} from '@/lib/salesDelivery';
import { count, formatDateTime, formatExpiry, money, moneyWhole, showQty, toNumber } from '@/lib/format';
import { toggleSort, type TableSort } from '@/lib/tableSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { useTypeahead } from '@/lib/useTypeahead';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import ThermalPrintModal from '@/components/ThermalPrintModal';
import { strengthSuffix } from '@/lib/productName';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  QtyUnit,
  Segmented,
  SelectBox,
  buttonClass,
  compactInputClass,
  inputClass,
  labelTextClass,
  smallButtonClass,
  textareaClass,
} from '@/components/ui/form';
import {
  errorText,
  KpiTile,
  PageHeader,
  StatusChip,
} from '../sales/invoices/_parts';

/** The reservation entity comes back whole, `updatedAt` included. */
type OrderRow = Reservation & { updatedAt?: string };

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const ORDER_DEFAULT_SORT: TableSort<ReservationSortColumn> = { column: 'updated', direction: 'DESC' };

const STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  ...RESERVATION_STATUSES.map((value) => ({ value, label: value })),
];

const PAYMENT_LABEL: Record<Reservation['paymentStatus'], string> = {
  not_requested: 'Not asked',
  pending: 'Link sent',
  paid: 'Paid',
};

const HOLD_HOURS = [4, 24, 48, 72, 168] as const;

type Dialog =
  | { kind: 'paid'; row: Reservation }
  | { kind: 'collect'; row: Reservation }
  | { kind: 'release'; row: Reservation }
  | { kind: 'items'; row: Reservation };

/**
 * Online and phone orders: stock held for somebody who is not at the counter.
 *
 * The hold is the feature - between taking the order and the patient
 * arriving, the counter could otherwise sell the last strip to whoever is
 * standing there. A hold can carry a payment link (its expiry is the hold's),
 * be marked paid when the money comes some other way, become a bill when it
 * is collected, or be released with a reason. Every hold lapses on its own
 * deadline; the hourly job marks those Expired.
 */
export default function OnlineOrdersPage() {
  const { currentUser, activeBranch, activePharmacyId, hasAccess } = useRBAC();
  const toast = useToast();
  // pharmacy.controller.ts: list/create/collect/release take dispensing:issue;
  // payment-link and paid take pharmacy.billing:payment.
  const canUse = hasAccess('CAN_CREATE_POS_BILL');
  const canTakePayment = hasAccess('CAN_RECORD_PAYMENTS');

  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePersistentSort('online-orders', ORDER_DEFAULT_SORT, RESERVATION_SORT_DIRECTIONS);

  const [rows, setRows] = useState<Reservation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [printing, setPrinting] = useState<PosSale | null>(null);

  const load = useCallback(async () => {
    if (!canUse) return;
    setIsLoading(true);
    try {
      setRows(await salesDeliveryApi.listReservations({ status, pharmacyId: activePharmacyId }));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(errorText(err, 'The orders could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canUse, status, activePharmacyId]);

  useDebouncedLoadEffect(load, [load], 0);

  const summary = useMemo(() => holdSummary(rows), [rows]);
  const shown = useMemo(() => sortReservations(searchReservations(rows, search), sort), [rows, search, sort]);
  const paged = usePagedRows(shown, `${status}|${search.trim()}|${activePharmacyId ?? ''}`);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as ReservationSortColumn, RESERVATION_SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || status !== '';
  const resetFilters = () => {
    setSearch('');
    setStatus('');
  };

  const copyLink = useCallback(
    async (url: string) => {
      try {
        await navigator.clipboard.writeText(url);
        toast.success('Payment link copied.');
      } catch {
        toast.info(url);
      }
    },
    [toast],
  );

  const raiseLink = useCallback(
    async (row: Reservation) => {
      setLinking(row.id);
      const updated = await toast.run(() => salesDeliveryApi.reservationPaymentLink(row.id), {
        success: `Payment link raised for ${row.code}.`,
        failure: 'Could not raise a payment link.',
      });
      setLinking(null);
      if (updated) {
        await load();
        if (updated.paymentLinkUrl) void copyLink(updated.paymentLinkUrl);
      }
    },
    [toast, load, copyLink],
  );

  const columns = useMemo<ColumnDef<OrderRow>[]>(
    () => [
      {
        id: 'created',
        header: 'Order',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{row.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(row.createdAt)}</div>
            {row.source === 'online' && (
              <StatusChip tone="bg-info/15 text-info-emphasis border-info/40">Patient portal</StatusChip>
            )}
          </>
        ),
      },
      {
        id: 'customer',
        header: 'Customer',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold">{row.customerName ?? '—'}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{row.customerMobile ?? '—'}</div>
          </>
        ),
      },
      {
        id: 'items',
        header: 'Items',
        meta: { className: 'text-xs text-foreground align-top min-w-48 max-w-64', wrap: true },
        cell: ({ row: { original: row } }) => (
          <button
            type="button"
            onClick={() => setDialog({ kind: 'items', row })}
            className="text-left hover:text-primary-emphasis"
          >
            <span className="line-clamp-2">
              {(row.items ?? []).map((item) => `${item.medicineName} × ${showQty(item.qty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel })}`).join(', ') || '—'}
            </span>
          </button>
        ),
      },
      {
        id: 'amount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground align-top' },
        cell: ({ row: { original: row } }) => money(reservationAmountDue(row)),
      },
      {
        id: 'payment',
        header: 'Payment',
        meta: { className: 'text-xs text-foreground align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className={row.paymentStatus === 'paid' ? 'text-success-emphasis font-semibold' : ''}>
              {PAYMENT_LABEL[row.paymentStatus] ?? row.paymentStatus}
            </div>
            {row.paymentReference && (
              <div className="text-[11px] text-muted-foreground tabular-nums">{row.paymentReference}</div>
            )}
            {row.paymentLinkUrl && row.paymentStatus !== 'paid' && (
              <button
                type="button"
                onClick={() => void copyLink(row.paymentLinkUrl as string)}
                className="text-[11px] text-primary-emphasis inline-flex items-center gap-1"
              >
                <Copy className="w-3 h-3" /> Copy link
              </button>
            )}
          </>
        ),
      },
      {
        id: 'expires',
        header: 'Held until',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            {formatDateTime(row.expiresAt)}
            {isHolding(row) && <div className="text-[11px] text-muted-foreground">{holdTimeLeft(row.expiresAt)}</div>}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs align-top' },
        cell: ({ row: { original: row } }) => (
          <>
            <StatusChip tone={reservationStatusTone(row.status)}>{row.status}</StatusChip>
            {row.releaseReason && (
              <div
                className="text-[11px] text-muted-foreground mt-0.5 max-w-40 mx-auto truncate"
                title={row.releaseReason}
              >
                {row.releaseReason}
              </div>
            )}
          </>
        ),
      },
      dateModifiedColumn<OrderRow>((row) => row.updatedAt ?? row.createdAt, { id: 'updated', sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: row } }) => {
          const actions = reservationActions(row);
          return (
            <RowActions
              label={`Actions for ${row.code}`}
              actions={[
                {
                  label: 'Collect',
                  icon: PackageCheck,
                  onSelect: () => setDialog({ kind: 'collect', row }),
                  hidden: !actions.collect,
                },
                {
                  label: linking === row.id ? 'Raising link…' : row.paymentLinkUrl ? 'New link' : 'Payment link',
                  icon: Link2,
                  onSelect: () => void raiseLink(row),
                  disabled: linking === row.id,
                  hidden: !(canTakePayment && actions.paymentLink),
                },
                {
                  label: 'Paid',
                  icon: CheckCircle2,
                  title: 'Mark paid',
                  onSelect: () => setDialog({ kind: 'paid', row }),
                  hidden: !(canTakePayment && actions.markPaid),
                },
                {
                  label: 'Release',
                  icon: Undo2,
                  tone: 'danger',
                  separatorBefore: true,
                  title: 'Let the held stock go',
                  onSelect: () => setDialog({ kind: 'release', row }),
                  hidden: !actions.release,
                },
              ]}
            />
          );
        },
      },
    ],
    [canTakePayment, linking, raiseLink, copyLink],
  );

  if (!canUse) {
    return (
      <PermissionNote>
        {permissionHelp('manage online orders', currentUser?.role, ['tenant:pharmacy.dispensing:issue'])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={ShoppingBag}
        title="Online orders"
        subtitle="Stock held for phone and online orders until it is paid for and collected, or let go."
        actions={
          <button onClick={() => setIsCreating(true)} className={smallButtonClass.primary}>
            <Plus className="w-3.5 h-3.5" /> Hold stock for an order
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile label="Live holds" value={count(summary.live)} tone="text-info-emphasis" />
        <KpiTile label="Paid, awaiting pickup" value={count(summary.paidWaiting)} tone="text-success-emphasis" />
        <KpiTile label="Value on hold" value={moneyWhole(summary.value)} tone="text-primary-emphasis" />
        <KpiTile
          label="Lapsing within a day"
          value={count(summary.lapsingSoon)}
          tone={summary.lapsingSoon > 0 ? 'text-warning-emphasis' : 'text-foreground'}
        />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Order code, customer, mobile or medicine…"
          filters={
            <DataTableFilter label="Status" value={status} onChange={setStatus} options={STATUS_OPTIONS} />
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="orders"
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
            ) : rows.length === 0 ? (
              'No stock is held for an order.'
            ) : (
              'No order matches that search.'
            )
          }
          footerContent={
            rows.length >= 200 ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest 200 orders - pick a status to see older ones.
              </p>
            ) : undefined
          }
        />
      </div>

      {isCreating && (
        <HoldModal
          branchId={activeBranch.branchId ?? undefined}
          pharmacyId={activePharmacyId}
          onClose={() => setIsCreating(false)}
          onSaved={() => {
            setIsCreating(false);
            void load();
          }}
        />
      )}
      {dialog?.kind === 'items' && <ItemsModal row={dialog.row} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'paid' && (
        <MarkPaidModal
          row={dialog.row}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {dialog?.kind === 'release' && (
        <ReleaseModal
          row={dialog.row}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void load();
          }}
        />
      )}
      {dialog?.kind === 'collect' && (
        <CollectModal
          row={dialog.row}
          branchId={activeBranch.branchId ?? undefined}
          pharmacyId={activePharmacyId}
          onClose={() => setDialog(null)}
          onSaved={(sale) => {
            setDialog(null);
            setPrinting(sale);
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

const findMedicines = (term: string) => inventoryApi.searchMedicines(term).then((page) => page.data);

interface DraftLine {
  medicine: Medicine;
  qty: string;
}

function HoldModal({
  branchId,
  pharmacyId,
  onClose,
  onSaved,
}: {
  branchId: string | undefined;
  pharmacyId: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [hours, setHours] = useState('48');
  const [notes, setNotes] = useState('');
  const [term, setTerm] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const { results, isSearching } = useTypeahead(term, findMedicines);

  const items = reservationLines(lines.map((line) => ({ medicineId: line.medicine.id, qty: line.qty })));
  // What the server will snapshot: today's selling price per unit.
  const estimate = lines.reduce(
    (sum, line) => sum + toNumber(line.medicine.sellingPrice) * Math.max(0, Math.trunc(toNumber(line.qty))),
    0,
  );

  const add = (medicine: Medicine) => {
    setLines((current) =>
      current.some((line) => line.medicine.id === medicine.id) ? current : [...current, { medicine, qty: '1' }],
    );
    setTerm('');
  };

  const problem = !customerName.trim()
    ? 'Enter the name the order is held under.'
    : items.length === 0
      ? 'Add at least one medicine.'
      : null;

  const save = async () => {
    if (problem) return;
    setIsSaving(true);
    const saved = await toast.run(
      () =>
        salesDeliveryApi.createReservation({
          branchId,
          pharmacyId,
          customerName: customerName.trim(),
          customerMobile: customerMobile.trim() || undefined,
          holdForHours: Number(hours),
          items,
          notes: notes.trim() || undefined,
        }),
      { success: (row) => `${row.code} is holding the stock.`, failure: 'Could not hold the stock.' },
    );
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title="Hold stock for an order"
      description="Batches are picked first-expiry-first, as for a sale, and the price is fixed at today's."
      icon={PackageOpen}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={Boolean(problem) || isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageOpen className="w-4 h-4" />}
            Hold {lines.length > 0 && `• ${money(estimate)}`}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={3}>
          <Field label="Customer" required>
            <input autoFocus value={customerName} onChange={(e) => setCustomerName(e.target.value)} maxLength={255} className={inputClass} />
          </Field>
          <Field label="Mobile">
            <input value={customerMobile} onChange={(e) => setCustomerMobile(e.target.value)} maxLength={20} className={inputClass} />
          </Field>
          <Field label="Hold for">
            <SelectBox value={hours} onChange={setHours}>
              {HOLD_HOURS.map((value) => (
                <option key={value} value={value}>
                  {value < 24 ? `${value} hours` : value === 168 ? '1 week' : `${value / 24} day${value === 24 ? '' : 's'}`}
                </option>
              ))}
            </SelectBox>
          </Field>
        </FormGrid>

        <Field label="Add a medicine">
          <div className="relative">
            <Search className="pointer-events-none w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Name, generic or code"
              className={`${inputClass} pl-9`}
            />
            {isSearching && (
              <Loader2 className="w-4 h-4 animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            )}
          </div>
          {results.length > 0 && (
            <ul className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border">
              {results.map((medicine) => (
                <li key={medicine.id}>
                  <button
                    type="button"
                    onClick={() => add(medicine)}
                    disabled={toNumber(medicine.stockQty) <= 0}
                    className="w-full text-left px-3 py-2 text-[13px] hover:bg-muted disabled:opacity-50 flex justify-between gap-2"
                  >
                    <span>
                      <span className="font-semibold">{medicine.name}</span>
                      {strengthSuffix(medicine.name, medicine.strength) && (
                        <span className="text-muted-foreground"> {strengthSuffix(medicine.name, medicine.strength)}</span>
                      )}
                    </span>
                    <span className="whitespace-nowrap tabular-nums text-muted-foreground">
                      {showQty(medicine.stockQty, { unitsPerPack: medicine.unitsPerPurchaseUnit, packLabel: medicine.purchaseUnitLabel, unitLabel: medicine.salesUnitLabel })} in stock &bull; {money(medicine.sellingPrice)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Field>

        {lines.length > 0 && (
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-xs font-semibold text-muted-foreground border-b border-border">
                <th className="py-2">Medicine</th>
                <th className="py-2 w-24">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Amount</th>
                <th className="py-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((line, index) => (
                <tr key={line.medicine.id}>
                  <td className="py-2 text-foreground">{line.medicine.name}</td>
                  <td className="py-2">
                    <QtyUnit unit={line.medicine.salesUnitLabel} qty={line.qty}>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={line.qty}
                        aria-label={`Quantity of ${line.medicine.name}`}
                        onChange={(event) =>
                          setLines((current) =>
                            current.map((entry, at) => (at === index ? { ...entry, qty: event.target.value } : entry)),
                          )
                        }
                        className={`${compactInputClass} tabular-nums`}
                      />
                    </QtyUnit>
                  </td>
                  <td className="py-2 text-right tabular-nums">{money(line.medicine.sellingPrice)}</td>
                  <td className="py-2 text-right tabular-nums font-semibold">
                    {money(toNumber(line.medicine.sellingPrice) * Math.max(0, Math.trunc(toNumber(line.qty))))}
                  </td>
                  <td className="py-2 text-right">
                    <button
                      type="button"
                      onClick={() => setLines((current) => current.filter((_, at) => at !== index))}
                      aria-label={`Remove ${line.medicine.name}`}
                      className="p-1 rounded hover:bg-muted text-muted-foreground"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <Field label="Notes">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={inputClass} />
        </Field>

        {problem && <Notice tone="muted">{problem}</Notice>}
      </div>
    </Modal>
  );
}

function ItemsModal({ row, onClose }: { row: Reservation; onClose: () => void }) {
  return (
    <Modal
      title={row.code}
      description={`${row.customerName ?? '—'}${row.customerMobile ? ` • ${row.customerMobile}` : ''}`}
      icon={PackageOpen}
      size="lg"
      onClose={onClose}
    >
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="text-xs font-semibold text-muted-foreground border-b border-border">
            <th className="py-2">Item</th>
            <th className="py-2">Batch</th>
            <th className="py-2">Expiry</th>
            <th className="py-2 text-right">Qty</th>
            <th className="py-2 text-right">Rate</th>
            <th className="py-2 text-right">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {(row.items ?? []).map((item) => (
            <tr key={item.id} className="text-foreground">
              <td className="py-2">{item.medicineName}</td>
              <td className="py-2 tabular-nums text-primary-emphasis">{item.batchNo ?? '—'}</td>
              <td className="py-2 tabular-nums">{formatExpiry(item.expiryDate)}</td>
              <td className="py-2 text-right tabular-nums whitespace-nowrap">{showQty(item.qty, { unitsPerPack: item.unitsPerPurchaseUnit, packLabel: item.purchaseUnitLabel, unitLabel: item.salesUnitLabel })}</td>
              <td className="py-2 text-right tabular-nums">{money(item.unitPrice)}</td>
              <td className="py-2 text-right tabular-nums font-bold">{money(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex justify-between border-t border-border pt-3 text-[13px] tabular-nums">
        <span className="text-muted-foreground">{row.notes ?? ''}</span>
        <span className="text-base font-bold text-primary-emphasis">
          {money(reservationAmountDue(row))}
          {toNumber(row.deliveryCharge) > 0 && (
            <span className="block text-xs font-normal text-muted-foreground">
              incl. {money(row.deliveryCharge)} delivery
            </span>
          )}
        </span>
      </div>
    </Modal>
  );
}

function MarkPaidModal({ row, onClose, onSaved }: { row: Reservation; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [reference, setReference] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    setIsSaving(true);
    const saved = await toast.run(() => salesDeliveryApi.markReservationPaid(row.id, reference.trim() || undefined), {
      success: `${row.code} marked paid.`,
      failure: 'Could not record the payment.',
    });
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title={`${row.code} paid`}
      description={`${money(reservationAmountDue(row))} from ${row.customerName ?? 'the customer'}`}
      icon={CheckCircle2}
      tone="success"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            Mark paid
          </button>
        </>
      }
    >
      <Field label="Payment reference" hint="The UPI or gateway reference, if there is one.">
        <input autoFocus value={reference} onChange={(e) => setReference(e.target.value)} maxLength={120} className={inputClass} />
      </Field>
    </Modal>
  );
}

function ReleaseModal({ row, onClose, onSaved }: { row: Reservation; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const save = async () => {
    if (!reason.trim()) return;
    setIsSaving(true);
    const saved = await toast.run(() => salesDeliveryApi.releaseReservation(row.id, reason.trim()), {
      success: `${row.code} released; the stock is back on the shelf.`,
      failure: 'Could not release it.',
    });
    setIsSaving(false);
    if (saved) onSaved();
  };

  return (
    <Modal
      title={`Release ${row.code}`}
      description="Puts the held stock back on the shelf."
      icon={Undo2}
      tone="danger"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button type="button" onClick={() => void save()} disabled={!reason.trim() || isSaving} className={buttonClass.danger}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Undo2 className="w-4 h-4" />}
            Release
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {row.paymentStatus === 'paid' && (
          <Notice tone="warning">This order is paid. Releasing it leaves the payment to be refunded separately.</Notice>
        )}
        <Field label="Why" required>
          <textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={textareaClass} />
        </Field>
      </div>
    </Modal>
  );
}

function CollectModal({
  row,
  branchId,
  pharmacyId,
  onClose,
  onSaved,
}: {
  row: Reservation;
  branchId: string | undefined;
  pharmacyId: string | undefined;
  onClose: () => void;
  onSaved: (sale: PosSale) => void;
}) {
  const toast = useToast();
  const isPaid = row.paymentStatus === 'paid';
  // Goods plus a storefront order's delivery: the bill carries both.
  const total = reservationAmountDue(row);
  const [method, setMethod] = useState<PosPaymentMethod>('Cash');
  const [amount, setAmount] = useState(total.toFixed(2));
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const paid = Math.round(toNumber(amount) * 100) / 100;
  const problem = isPaid ? null : paid < 0 ? 'Enter the amount received.' : null;

  const save = async () => {
    if (problem) return;
    setIsSaving(true);
    const sale = await toast.run(
      () =>
        salesDeliveryApi.collectReservation(row.id, {
          branchId: row.branchId ?? branchId,
          pharmacyId: row.pharmacyId ?? pharmacyId,
          paymentMethod: method,
          // Ignored by the server for a paid hold; the link already settled it.
          ...(isPaid ? {} : { paidAmount: paid }),
          notes: notes.trim() || undefined,
        }),
      { success: (bill) => `${row.code} collected as ${bill.code}.`, failure: 'Could not raise the bill.' },
    );
    setIsSaving(false);
    if (sale) onSaved(sale);
  };

  return (
    <Modal
      title={`Collect ${row.code}`}
      description="Raises the bill with the held batches, and prints it."
      icon={PackageCheck}
      tone="success"
      size="sm"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Back
          </button>
          <button type="button" onClick={() => void save()} disabled={Boolean(problem) || isSaving} className={buttonClass.primary}>
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <PackageCheck className="w-4 h-4" />}
            Raise the bill
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-foreground">
          {row.customerName ?? 'The customer'} &bull; {count(row.items?.length ?? 0)} items &bull;{' '}
          <strong className="tabular-nums">{money(total)}</strong>
        </p>
        <div>
          <span className={labelTextClass}>Paid by</span>
          <Segmented
            ariaLabel="Paid by"
            options={POS_PAYMENT_METHODS.map((value) => ({ value, label: value }))}
            value={method}
            onChange={setMethod}
          />
        </div>
        {isPaid ? (
          <Notice tone="success">Already paid{row.paymentReference ? ` (${row.paymentReference})` : ''}; nothing to collect.</Notice>
        ) : (
          <>
            <Field label="Amount received" hint={paid < total ? `${money(total - paid)} will be left due on the bill.` : undefined}>
              <Affix prefix="₹">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  className={`${inputClass} pl-8 font-semibold tabular-nums`}
                />
              </Affix>
            </Field>
          </>
        )}
        <Field label="Notes">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} className={inputClass} />
        </Field>
        {problem && <Notice tone="danger">{problem}</Notice>}
      </div>
    </Modal>
  );
}
