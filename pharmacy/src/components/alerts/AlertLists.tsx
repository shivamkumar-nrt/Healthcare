'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  PackageX,
  RefreshCcw,
  ShoppingCart,
  Thermometer,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import {
  ALERT_LABELS,
  ALERT_LINKS,
  DEFAULT_TRANSFER_STALE_DAYS,
  badgeText,
  daysInTransit,
  expiryAlertRows,
  expiryAlertValue,
  overdueCustomers,
  refillsDueNow,
  reorderAlerts,
  supplierDuesNow,
  type AlertType,
} from '@/lib/analyticsAlerts';
import type { PatientCreditRow, RefillDueRow } from '@/lib/api/analyticsApi';
import {
  transferSourceName,
  type BatchRegisterRow,
  type Medicine,
  type ReorderSuggestion,
  type StockTransferRow,
} from '@/lib/pharmacyApi';
import { count, expiryTone, formatDate, formatDateTime, money, moneyWhole, showPackQty, showQty } from '@/lib/format';
import { Notice, SelectBox } from '@/components/ui/form';
import { GateNote, Panel, PanelBody, ReportTable, type Column } from '@/components/analytics/ReportKit';
import type { AlertData } from './useAlertData';

/**
 * One list per alert type, and the digest that counts them all. Every list
 * links to the screen where the alert is actually dealt with - this page
 * finds the work, it does not do it.
 */

function HandleLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-[11px] font-bold text-primary-emphasis flex items-center gap-1">
      {children} <ArrowUpRight className="w-3.5 h-3.5" />
    </Link>
  );
}

const BADGE = 'px-2 py-0.5 rounded border text-[11px] font-black whitespace-nowrap';

/** Loose stock as the pharmacy shows quantities, "4 strips + 3 tablets"; loose when the pack is unknown. */
function Packs({
  qty,
  row,
  inPacks = false,
  className = '',
}: {
  qty: unknown;
  row: { unitsPerPurchaseUnit?: unknown; purchaseUnitLabel?: string | null; salesUnitLabel?: string | null };
  /** `qty` is counted in packs, not loose units. */
  inPacks?: boolean;
  className?: string;
}) {
  const units = { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel };
  return (
    <span className={`whitespace-nowrap ${className}`}>{inPacks ? showPackQty(qty, units) : showQty(qty, units)}</span>
  );
}

// ---------------------------------------------------------------------------
// Low stock
// ---------------------------------------------------------------------------

const LOW_STOCK_COLUMNS: Column<Medicine>[] = [
  { key: 'name', label: 'Item', sortValue: (row) => row.name, render: (row) => <span className="font-semibold">{row.name}</span> },
  { key: 'code', label: 'Code', sortValue: (row) => row.code, render: (row) => <span className="tabular-nums text-muted-foreground">{row.code}</span> },
  { key: 'category', label: 'Category', sortValue: (row) => row.category, render: (row) => row.category || '—' },
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => row.supplierName ?? '—' },
  { key: 'stockQty', label: 'In stock', align: 'right', firstDirection: 'ASC', sortValue: (row) => row.stockQty, render: (row) => <Packs qty={row.stockQty} row={row} /> },
  { key: 'reorderLevel', label: 'Reorder at', align: 'right', sortValue: (row) => row.reorderLevel, render: (row) => <Packs qty={row.reorderLevel} row={row} /> },
  {
    key: 'status',
    label: 'Status',
    align: 'center',
    sortValue: (row) => row.status,
    render: (row) => (
      <span
        className={`${BADGE} ${
          row.status === 'Out of Stock'
            ? 'bg-danger/20 text-danger-emphasis border-danger/40'
            : 'bg-warning/20 text-warning-emphasis border-warning/40'
        }`}
      >
        {row.status}
      </span>
    ),
  },
];

export function LowStockAlerts({ data }: { data: AlertData }) {
  const total = data.lowStock.data?.meta.totalItems ?? 0;
  return (
    <Panel
      title="Low and out of stock"
      icon={PackageX}
      hint="Items at or below their reorder level, and items with nothing left. Lowest stock first."
      actions={<HandleLink href={ALERT_LINKS['low-stock']}>Open low stock</HandleLink>}
    >
      {!data.gates.stockStatus ? (
        <GateNote gate="stockStatus" />
      ) : (
        <PanelBody state={data.lowStock}>
          {(page) => (
            <div className="space-y-3">
              {total > page.data.length && (
                <Notice tone="muted">
                  Showing the {count(page.data.length)} lowest of {count(total)} items - the full list is on the low
                  stock screen.
                </Notice>
              )}
              <ReportTable
                rows={page.data}
                columns={LOW_STOCK_COLUMNS}
                rowKey={(row) => row.id}
                noun="items"
                persistKey="alerts.low-stock"
                csvName="low stock"
                emptyText="Nothing is low or out of stock."
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Expiry
// ---------------------------------------------------------------------------

function expiryColumns(canSeeCosts: boolean): Column<BatchRegisterRow>[] {
  return [
    { key: 'medicineName', label: 'Item', sortValue: (row) => row.medicineName, render: (row) => <span className="font-semibold">{row.medicineName}</span> },
    { key: 'batchNo', label: 'Batch', sortValue: (row) => row.batchNo, render: (row) => <span className="tabular-nums text-primary-emphasis">{row.batchNo}</span> },
    { key: 'expiryDate', label: 'Expiry', sortValue: (row) => row.expiryDate, render: (row) => formatDate(row.expiryDate) },
    {
      key: 'daysToExpiry',
      label: 'Left',
      align: 'center',
      firstDirection: 'ASC',
      sortValue: (row) => row.daysToExpiry,
      render: (row) => {
        const tone = expiryTone(row.daysToExpiry);
        return <span className={`${BADGE} ${tone.className}`}>{tone.label}</span>;
      },
    },
    { key: 'stockQty', label: 'Qty', align: 'right', sortValue: (row) => row.stockQty, render: (row) => <Packs qty={row.stockQty} row={row} /> },
    ...(canSeeCosts
      ? [
          {
            key: 'stockValue',
            label: 'Value',
            align: 'right' as const,
            sortValue: (row: BatchRegisterRow) => row.stockValue,
            render: (row: BatchRegisterRow) => (row.stockValue === undefined ? '—' : money(row.stockValue)),
          },
        ]
      : []),
  ];
}

export function ExpiryAlerts({ data, canSeeCosts }: { data: AlertData; canSeeCosts: boolean }) {
  return (
    <Panel
      title="Expired and expiring within 90 days"
      icon={CalendarClock}
      hint="Batches with stock on the shelf, nearest expiry first."
      actions={<HandleLink href={ALERT_LINKS.expiry}>Open expiry</HandleLink>}
    >
      {!data.gates.batchRegister ? (
        <GateNote gate="batchRegister" />
      ) : (
        <PanelBody state={data.batches}>
          {(register) => {
            const rows = expiryAlertRows(register);
            const total = data.counts.expiry ?? 0;
            return (
              <div className="space-y-3">
                {canSeeCosts && total > 0 && expiryAlertValue(register) !== null && (
                  <Notice tone="warning">
                    {count(total)} batches worth {moneyWhole(expiryAlertValue(register))} at purchase price.
                  </Notice>
                )}
                {total > rows.length && (
                  <Notice tone="muted">
                    Showing the nearest {count(rows.length)} of {count(total)} - the rest are on the expiry screen.
                  </Notice>
                )}
                <ReportTable
                  rows={rows}
                  columns={expiryColumns(canSeeCosts)}
                  rowKey={(row) => row.id}
                  noun="batches"
                  persistKey="alerts.expiry"
                  csvName="expiry alerts"
                  emptyText="Nothing expired or expiring within 90 days."
                />
              </div>
            );
          }}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Reorder
// ---------------------------------------------------------------------------

const URGENCY_TONE: Record<ReorderSuggestion['urgency'], string> = {
  critical: 'bg-danger/20 text-danger-emphasis border-danger/40',
  due: 'bg-warning/20 text-warning-emphasis border-warning/40',
  watch: 'bg-muted text-foreground border-border',
};

function reorderColumns(canSeeCosts: boolean): Column<ReorderSuggestion>[] {
  return [
    { key: 'medicineName', label: 'Item', sortValue: (row) => row.medicineName, render: (row) => <span className="font-semibold">{row.medicineName}</span> },
    {
      key: 'urgency',
      label: 'Urgency',
      align: 'center',
      sortValue: (row) => (row.urgency === 'critical' ? 0 : row.urgency === 'due' ? 1 : 2),
      firstDirection: 'ASC',
      csv: (row) => row.urgency,
      render: (row) => <span className={`${BADGE} ${URGENCY_TONE[row.urgency]}`}>{row.urgency}</span>,
    },
    { key: 'onHandQty', label: 'On hand', align: 'right', sortValue: (row) => row.onHandQty, render: (row) => <Packs qty={row.onHandQty} row={row} /> },
    { key: 'reorderLevel', label: 'Reorder at', align: 'right', sortValue: (row) => row.reorderLevel, render: (row) => <Packs qty={row.reorderLevel} row={row} /> },
    {
      key: 'daysOfCover',
      label: 'Days of cover',
      align: 'right',
      firstDirection: 'ASC',
      sortValue: (row) => row.daysOfCover,
      render: (row) => (row.daysOfCover === null ? '—' : count(row.daysOfCover)),
    },
    {
      key: 'suggestedQty',
      label: 'Suggested',
      align: 'right',
      sortValue: (row) => row.suggestedQty,
      // Ordered in whole packs; older servers send only the loose figure.
      render: (row) =>
        row.suggestedPacks !== undefined && row.purchaseUnitLabel ? (
          <Packs qty={row.suggestedPacks} row={row} inPacks className="font-bold text-primary-emphasis" />
        ) : (
          <Packs qty={row.suggestedQty} row={row} className="font-bold text-primary-emphasis" />
        ),
    },
    ...(canSeeCosts
      ? [
          {
            key: 'estimatedCost',
            label: 'Est. cost',
            align: 'right' as const,
            sortValue: (row: ReorderSuggestion) => row.estimatedCost,
            render: (row: ReorderSuggestion) => money(row.estimatedCost),
          },
        ]
      : []),
    { key: 'reason', label: 'Why', sortValue: (row) => row.reason, render: (row) => <span className="text-muted-foreground">{row.reason}</span> },
  ];
}

export function ReorderAlerts({ data, canSeeCosts }: { data: AlertData; canSeeCosts: boolean }) {
  return (
    <Panel
      title="Due for reorder"
      icon={ShoppingCart}
      hint="Critical and due suggestions - at or below reorder level, or running out before a delivery could arrive. Tenant-wide."
      actions={<HandleLink href={ALERT_LINKS.reorder}>Draft purchase orders</HandleLink>}
    >
      {!data.gates.reorder ? (
        <GateNote gate="reorder" />
      ) : (
        <PanelBody state={data.reorder}>
          {(report) => (
            <ReportTable
              rows={reorderAlerts(report)}
              columns={reorderColumns(canSeeCosts)}
              rowKey={(row) => row.medicineId}
              noun="items"
              persistKey="alerts.reorder"
              csvName="reorder alerts"
              initialSort={{ column: 'urgency', direction: 'ASC' }}
              emptyText="Nothing needs reordering."
            />
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Refill
// ---------------------------------------------------------------------------

const REFILL_COLUMNS: Column<RefillDueRow>[] = [
  { key: 'patientName', label: 'Patient', sortValue: (row) => row.patientName, render: (row) => <span className="font-semibold">{row.patientName ?? '—'}</span> },
  { key: 'medicineName', label: 'Medicine', sortValue: (row) => row.medicineName, render: (row) => row.medicineName ?? '—' },
  { key: 'dispensedOn', label: 'Last dispensed', sortValue: (row) => row.dispensedOn, render: (row) => formatDate(row.dispensedOn) },
  { key: 'runOutDate', label: 'Runs out', sortValue: (row) => row.runOutDate, render: (row) => formatDate(row.runOutDate) },
  {
    key: 'daysUntilRunOut',
    label: 'When',
    align: 'center',
    firstDirection: 'ASC',
    sortValue: (row) => row.daysUntilRunOut,
    render: (row) => {
      const days = row.daysUntilRunOut;
      if (days === null) return '—';
      const tone =
        days < 0
          ? 'bg-danger/20 text-danger-emphasis border-danger/40'
          : days === 0
            ? 'bg-warning/20 text-warning-emphasis border-warning/40'
            : 'bg-info/20 text-info-emphasis border-info/40';
      const label = days < 0 ? `${-days}d out` : days === 0 ? 'Today' : `In ${days}d`;
      return <span className={`${BADGE} ${tone}`}>{label}</span>;
    },
  },
  {
    key: 'refills',
    label: 'Refills used',
    align: 'right',
    sortValue: (row) => row.refillsUsed,
    csv: (row) => `${row.refillsUsed}/${row.refillsAuthorised ?? 'open'}`,
    render: (row) => `${count(row.refillsUsed)} / ${row.refillsAuthorised === null ? 'open' : count(row.refillsAuthorised)}`,
  },
];

export function RefillAlerts({ data }: { data: AlertData }) {
  return (
    <Panel
      title="Refills due"
      icon={RefreshCcw}
      hint="Patients whose repeat medicine has run out or runs out within three days, and who are still entitled to a refill."
      actions={<HandleLink href={ALERT_LINKS.refill}>Open refill reminders</HandleLink>}
    >
      {!data.gates.refills ? (
        <GateNote gate="refills" />
      ) : (
        <PanelBody state={data.refills}>
          {(worklist) => (
            <div className="space-y-3">
              {worklist.blocked.length > 0 && (
                <Notice tone="muted">
                  {count(worklist.blocked.length)} more patient(s) are due but have used up their repeats - they need a
                  review appointment, listed on the reminders screen.
                </Notice>
              )}
              <ReportTable
                rows={refillsDueNow(worklist)}
                columns={REFILL_COLUMNS}
                rowKey={(row) => `${row.prescriptionId}|${row.medicineId}`}
                noun="refills"
                persistKey="alerts.refills"
                csvName="refills due"
                emptyText="No refill is due."
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Outstanding
// ---------------------------------------------------------------------------

const CUSTOMER_COLUMNS: Column<PatientCreditRow>[] = [
  { key: 'customerName', label: 'Customer', sortValue: (row) => row.customerName, render: (row) => <span className="font-semibold">{row.customerName}</span> },
  { key: 'customerMobile', label: 'Mobile', sortValue: (row) => row.customerMobile, render: (row) => <span className="tabular-nums">{row.customerMobile ?? '—'}</span> },
  { key: 'billCount', label: 'Bills', align: 'right', sortValue: (row) => row.billCount, render: (row) => count(row.billCount) },
  {
    key: 'overdue',
    label: 'Over 30 days',
    align: 'right',
    sortValue: (row) => row.buckets.days30 + row.buckets.days60 + row.buckets.days90Plus,
    render: (row) => (
      <span className="font-bold text-danger-emphasis">
        {money(row.buckets.days30 + row.buckets.days60 + row.buckets.days90Plus)}
      </span>
    ),
  },
  { key: 'outstanding', label: 'Total owed', align: 'right', sortValue: (row) => row.outstanding, render: (row) => money(row.outstanding) },
  { key: 'oldestDays', label: 'Oldest (days)', align: 'right', sortValue: (row) => row.oldestDays, render: (row) => count(row.oldestDays) },
];

interface SupplierBillRow {
  billId: string;
  billNo: string;
  supplierName: string;
  dueDate: string | null;
  daysToDue: number | null;
  outstanding: number;
}

const SUPPLIER_BILL_COLUMNS: Column<SupplierBillRow>[] = [
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => <span className="font-semibold">{row.supplierName}</span> },
  { key: 'billNo', label: 'Bill', sortValue: (row) => row.billNo, render: (row) => <span className="tabular-nums">{row.billNo}</span> },
  { key: 'dueDate', label: 'Due', sortValue: (row) => row.dueDate, render: (row) => formatDate(row.dueDate) },
  {
    key: 'daysToDue',
    label: 'When',
    align: 'center',
    firstDirection: 'ASC',
    sortValue: (row) => row.daysToDue,
    render: (row) => {
      const days = row.daysToDue ?? 0;
      return days < 0 ? (
        <span className={`${BADGE} bg-danger/20 text-danger-emphasis border-danger/40`}>{-days}d overdue</span>
      ) : (
        <span className={`${BADGE} bg-warning/20 text-warning-emphasis border-warning/40`}>
          {days === 0 ? 'Today' : `In ${days}d`}
        </span>
      );
    },
  },
  {
    key: 'outstanding',
    label: 'Outstanding',
    align: 'right',
    sortValue: (row) => row.outstanding,
    render: (row) => <span className="font-bold text-warning-emphasis">{money(row.outstanding)}</span>,
  },
];

export function OutstandingAlerts({ data }: { data: AlertData }) {
  return (
    <div className="space-y-4">
      <Panel
        title="Customers overdue"
        icon={Wallet}
        hint="Customers with money owed for more than 30 days, aged from the invoice date."
        actions={<HandleLink href={ALERT_LINKS.customerDues}>Open the khata</HandleLink>}
      >
        {!data.gates.patientCredit ? (
          <GateNote gate="patientCredit" />
        ) : (
          <PanelBody state={data.credit}>
            {(credit) => (
              <ReportTable
                rows={overdueCustomers(credit)}
                columns={CUSTOMER_COLUMNS}
                rowKey={(row) => row.key}
                noun="customers"
                persistKey="alerts.outstanding.customers"
                csvName="customers overdue"
                initialSort={{ column: 'overdue', direction: 'DESC' }}
                emptyText="No customer is overdue."
              />
            )}
          </PanelBody>
        )}
      </Panel>

      <Panel
        title="Supplier bills due"
        icon={Banknote}
        hint="Bills overdue or falling due within seven days. Returns awaiting credit are not netted here."
        actions={<HandleLink href={ALERT_LINKS.supplierDues}>Open purchase invoices</HandleLink>}
      >
        {!data.gates.payablesDueSchedule ? (
          <GateNote gate="payablesDueSchedule" />
        ) : (
          <PanelBody state={data.dues}>
            {(schedule) => (
              <ReportTable
                rows={supplierDuesNow(schedule).flatMap((supplier) =>
                  supplier.bills.map((bill) => ({ ...bill, supplierName: supplier.supplierName })),
                )}
                columns={SUPPLIER_BILL_COLUMNS}
                rowKey={(row) => row.billId}
                noun="bills"
                persistKey="alerts.outstanding.suppliers"
                csvName="supplier bills due"
                initialSort={{ column: 'daysToDue', direction: 'ASC' }}
                emptyText="No supplier bill is due this week."
              />
            )}
          </PanelBody>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Transfers
// ---------------------------------------------------------------------------

const TRANSFER_COLUMNS: Column<StockTransferRow>[] = [
  { key: 'code', label: 'Transfer', sortValue: (row) => row.code, render: (row) => <span className="font-bold text-primary-emphasis">{row.code}</span> },
  { key: 'medicine', label: 'Item', sortValue: (row) => row.medicine?.name, render: (row) => row.medicine?.name ?? '—' },
  { key: 'batch', label: 'Batch', sortValue: (row) => row.batch?.batchNo, render: (row) => <span className="tabular-nums">{row.batch?.batchNo ?? '—'}</span> },
  { key: 'from', label: 'From', sortValue: (row) => transferSourceName(row), render: (row) => transferSourceName(row) },
  { key: 'to', label: 'To', sortValue: (row) => row.destinationPharmacy?.name, render: (row) => row.destinationPharmacy?.name ?? '—' },
  { key: 'quantity', label: 'Qty', align: 'right', sortValue: (row) => row.quantity, render: (row) => <Packs qty={row.quantity} row={row} /> },
  { key: 'dispatchedAt', label: 'Dispatched', sortValue: (row) => row.dispatchedAt, render: (row) => formatDateTime(row.dispatchedAt) },
  {
    key: 'days',
    label: 'On the road',
    align: 'right',
    sortValue: (row) => daysInTransit(row.dispatchedAt),
    render: (row) => {
      const days = daysInTransit(row.dispatchedAt);
      return <span className="font-bold text-warning-emphasis">{days === null ? 'Undated' : `${days}d`}</span>;
    },
  },
];

export const STALE_DAY_OPTIONS = [1, 2, 3, 7] as const;

export function TransferAlerts({
  data,
  staleDays,
  onStaleDaysChange,
}: {
  data: AlertData;
  staleDays: number;
  onStaleDaysChange: (days: number) => void;
}) {
  return (
    <Panel
      title="Transfers stuck in transit"
      icon={ArrowLeftRight}
      hint="Stock that left one shelf and has not been received at the other."
      actions={
        <>
          <div className="w-40">
            <SelectBox
              compact
              value={staleDays}
              onChange={(value) => onStaleDaysChange(Number(value) || DEFAULT_TRANSFER_STALE_DAYS)}
              aria-label="Older than"
            >
              {STALE_DAY_OPTIONS.map((days) => (
                <option key={days} value={days}>
                  Older than {days} day{days === 1 ? '' : 's'}
                </option>
              ))}
            </SelectBox>
          </div>
          <HandleLink href={ALERT_LINKS.transfer}>Open transfers</HandleLink>
        </>
      }
    >
      {!data.gates.inTransit ? (
        <GateNote gate="inTransit" />
      ) : (
        <PanelBody state={data.transfers}>
          {(rows) => (
            <div className="space-y-3">
              {rows.length > (data.stale?.length ?? 0) && (
                <Notice tone="muted">
                  {count(rows.length - (data.stale?.length ?? 0))} more in transit for less than {staleDays} day(s).
                </Notice>
              )}
              <ReportTable
                rows={data.stale ?? []}
                columns={TRANSFER_COLUMNS}
                rowKey={(row) => row.id}
                noun="transfers"
                persistKey="alerts.transfers.stale"
                csvName="transfers in transit"
                initialSort={{ column: 'days', direction: 'DESC' }}
                emptyText="Nothing has been on the road that long."
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Business digest
// ---------------------------------------------------------------------------

interface DigestCard {
  key: string;
  label: string;
  icon: LucideIcon;
  count: number | null;
  detail: string;
  /** The tab on this page; omitted for alerts with no list of their own. */
  tab?: AlertType;
  handleHref: string;
  handleLabel: string;
  allowed: boolean;
}

export function BusinessDigest({
  data,
  canSeeCosts,
  staleDays,
}: {
  data: AlertData;
  canSeeCosts: boolean;
  staleDays: number;
}) {
  const { counts } = data;
  const expiryValue = expiryAlertValue(data.batches.data);
  const cash = data.cash.data;

  const cards: DigestCard[] = [
    {
      key: 'low-stock',
      label: ALERT_LABELS['low-stock'],
      icon: PackageX,
      count: counts['low-stock'],
      detail: 'Items at or below reorder level, or out.',
      tab: 'low-stock',
      handleHref: ALERT_LINKS['low-stock'],
      handleLabel: 'Low stock',
      allowed: data.gates.stockStatus,
    },
    {
      key: 'expiry',
      label: ALERT_LABELS.expiry,
      icon: CalendarClock,
      count: counts.expiry,
      detail:
        canSeeCosts && expiryValue
          ? `Batches expired or inside 90 days - ${moneyWhole(expiryValue)} at cost.`
          : 'Batches expired or inside 90 days.',
      tab: 'expiry',
      handleHref: ALERT_LINKS.expiry,
      handleLabel: 'Expiry',
      allowed: data.gates.batchRegister,
    },
    {
      key: 'reorder',
      label: ALERT_LABELS.reorder,
      icon: ShoppingCart,
      count: counts.reorder,
      detail: 'Critical and due reorder suggestions.',
      tab: 'reorder',
      handleHref: ALERT_LINKS.reorder,
      handleLabel: 'Purchase suggestion',
      allowed: data.gates.reorder,
    },
    {
      key: 'refill',
      label: ALERT_LABELS.refill,
      icon: RefreshCcw,
      count: counts.refill,
      detail: 'Patients due a refill they are entitled to.',
      tab: 'refill',
      handleHref: ALERT_LINKS.refill,
      handleLabel: 'Refill reminders',
      allowed: data.gates.refills,
    },
    {
      key: 'outstanding',
      label: ALERT_LABELS.outstanding,
      icon: Wallet,
      count: counts.outstanding,
      detail: 'Customers over 30 days, and supplier bills due this week.',
      tab: 'outstanding',
      handleHref: ALERT_LINKS.customerDues,
      handleLabel: 'Khata',
      allowed: data.gates.patientCredit || data.gates.payablesDueSchedule,
    },
    {
      key: 'transfer',
      label: ALERT_LABELS.transfer,
      icon: ArrowLeftRight,
      count: counts.transfer,
      detail: `In transit ${staleDays}+ day(s), or undated.`,
      tab: 'transfer',
      handleHref: ALERT_LINKS.transfer,
      handleLabel: 'Transfers',
      allowed: data.gates.inTransit,
    },
    {
      key: 'cold-chain',
      label: 'Cold chain',
      icon: Thermometer,
      count: counts.coldChain,
      detail:
        data.coldChain.data && data.coldChain.data.length > 0
          ? `Not read lately: ${data.coldChain.data
              .slice(0, 3)
              .map((gap) => gap.fullCode)
              .join(', ')}${data.coldChain.data.length > 3 ? '…' : ''}`
          : 'Fridges and cold rooms nobody has read in a day.',
      handleHref: ALERT_LINKS.coldChain,
      handleLabel: 'Storage locations',
      allowed: data.gates.coldChain,
    },
    {
      key: 'cash',
      label: 'Cash not closed',
      icon: Banknote,
      count: counts.cashOpen,
      detail: cash
        ? counts.cashOpen
          ? `${formatDate(cash.businessDate)}: ${money(cash.cashCollected)} taken in cash and the drawer was never closed.`
          : `${formatDate(cash.businessDate)}: ${cash.existing ? 'closed.' : 'no cash moved.'}`
        : "Yesterday's drawer.",
      handleHref: ALERT_LINKS.cash,
      handleLabel: 'Cash book',
      allowed: data.gates.cashClosure,
    },
  ];

  const visible = cards.filter((card) => card.allowed);
  if (visible.length === 0) {
    return (
      <Notice tone="muted">
        None of the alerts is part of your role. Each alert type opens with the permission of the screen it belongs to.
      </Notice>
    );
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
      {visible.map((card) => {
        const Icon = card.icon;
        const needsAction = (card.count ?? 0) > 0;
        return (
          <div
            key={card.key}
            className={`glass-card p-4 rounded-2xl border bg-card space-y-2 ${
              needsAction ? 'border-warning/50' : 'border-border'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-foreground flex items-center gap-2">
                <Icon className={`w-4 h-4 ${needsAction ? 'text-warning-emphasis' : 'text-muted-foreground'}`} />
                {card.label}
              </span>
              <span
                className={`text-lg font-black tabular-nums ${
                  card.count === null ? 'text-muted-foreground' : needsAction ? 'text-warning-emphasis' : 'text-success-emphasis'
                }`}
              >
                {card.key === 'cash' && card.count !== null ? (card.count ? 'Open' : 'OK') : badgeText(card.count)}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground min-h-8">{card.detail}</p>
            <div className="flex items-center justify-between gap-2">
              {card.tab ? (
                <Link
                  href={`/alerts?type=${card.tab}`}
                  className="text-[11px] font-bold text-foreground hover:text-primary-emphasis"
                >
                  See the list
                </Link>
              ) : (
                <span />
              )}
              <HandleLink href={card.handleHref}>{card.handleLabel}</HandleLink>
            </div>
          </div>
        );
      })}
    </div>
  );
}
