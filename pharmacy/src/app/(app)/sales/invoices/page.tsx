'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Download, FileDown, FileText, IndianRupee, Link2, Printer, RotateCcw, Send } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { posApi, POS_PAYMENT_METHODS, type PosSale } from '@/lib/pharmacyApi';

import { downloadSaleInvoicePdf } from '@/lib/invoicePdf';
import { SALES_LIST_LIMIT, salesDeliveryApi } from '@/lib/api/salesDeliveryApi';
import {
  filterByPaymentStatus,
  INVOICE_SORT_DIRECTIONS,
  invoiceNumberOf,
  invoiceTotals,
  invoicesOnly,
  PAYMENT_STATUS_FILTERS,
  paymentStatusTone,
  sortInvoices,
  type InvoiceSortColumn,
  type PaymentStatusFilter,
} from '@/lib/salesDelivery';
import { count, daysAgoIso, formatDateTime, money, moneyWhole, todayIso } from '@/lib/format';
import { toggleSort, type TableSort } from '@/lib/tableSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import ThermalPrintModal from '@/components/ThermalPrintModal';
import PosCollectDueModal from '@/components/PosCollectDueModal';
import PaymentLinkModal from '@/components/PaymentLinkModal';
import { canSendPaymentLink } from '@/lib/paymentGateway';
import { inputClass, smallButtonClass } from '@/components/ui/form';
import {
  errorText,
  KpiTile,
  PageHeader,
  SendInvoiceModal,
  StatusChip,
} from './_parts';
import { SaleReturnLine } from '@/components/SaleReturnLine';
import { PaymentBreakdown } from '@/components/PaymentBreakdown';

const TENDER_OPTIONS = [
  { value: '', label: 'Any tender' },
  ...POS_PAYMENT_METHODS.map((method) => ({ value: method, label: method })),
];

const CUSTOMER_OPTIONS = [
  { value: '', label: 'All customers' },
  { value: 'patient', label: 'Patients' },
  { value: 'walkin', label: 'Walk-ins' },
];

const STATUS_OPTIONS = PAYMENT_STATUS_FILTERS.map((status) => ({
  value: status,
  label: status === 'All' ? 'Any status' : status,
}));

/** Newest change first, as on every list; a sort the operator picks is remembered. */
const INVOICE_DEFAULT_SORT: TableSort<InvoiceSortColumn> = { column: 'updated', direction: 'DESC' };

/**
 * Invoices: every counter bill, as the GST invoice the customer holds.
 *
 * The same bills as Sales logs, read for a different job - finding one
 * invoice and doing something with it: print it again on the counter's paper,
 * save the PDF, send it to the customer, or take the money still owed on it.
 * Edits to a bill are recorded as adjustment rows; those are left out, so
 * each sale is one invoice here.
 */
export default function SalesInvoicesPage() {
  // `useSearchParams` needs a Suspense boundary in Next 16.
  return (
    <Suspense fallback={null}>
      <SalesInvoicesScreen />
    </Suspense>
  );
}

function SalesInvoicesScreen() {
  const { currentUser, activePharmacyId, hasAccess } = useRBAC();
  const toast = useToast();
  const canRead = hasAccess('CAN_VIEW_PATIENT_LOGS');
  const canCollect = hasAccess('CAN_CREATE_POS_BILL');
  // A return is raised at the counter (dispensing:issue, as the POS gates it).
  const canReturn = canCollect;
  const router = useRouter();

  // Opened from the top bar's search with `?search=` (an invoice number, a
  // bill code, a customer): look at every date, since the bill being asked
  // for may be older than the usual 30-day window. A new `?search=` while
  // the screen is open replaces the old one.
  const urlSearch = useSearchParams().get('search') ?? '';
  const [dateFrom, setDateFrom] = useState(urlSearch ? '' : daysAgoIso(30));
  const [dateTo, setDateTo] = useState(urlSearch ? '' : todayIso());
  const [search, setSearch] = useState(urlSearch);
  const [seenUrlSearch, setSeenUrlSearch] = useState(urlSearch);
  if (urlSearch !== seenUrlSearch) {
    setSeenUrlSearch(urlSearch);
    setSearch(urlSearch);
    if (urlSearch) {
      setDateFrom('');
      setDateTo('');
    }
  }
  const [paymentMethod, setPaymentMethod] = useState('');
  const [customerType, setCustomerType] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusFilter>('All');
  const [sort, setSort] = usePersistentSort('sales.invoices', INVOICE_DEFAULT_SORT, INVOICE_SORT_DIRECTIONS);

  const [sales, setSales] = useState<PosSale[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<PosSale | null>(null);
  const [sending, setSending] = useState<PosSale | null>(null);
  const [collecting, setCollecting] = useState<PosSale | null>(null);
  const [linking, setLinking] = useState<PosSale | null>(null);

  const query = useMemo(
    () => ({
      dateFrom,
      dateTo,
      kind: 'Sale',
      limit: SALES_LIST_LIMIT,
      search: search.trim(),
      paymentMethod,
      customerType,
      // Filtered on the server so the 500-bill page is spent on this status;
      // `filterByPaymentStatus` below stays as a guard for legacy null rows.
      paymentStatus: paymentStatus === 'All' ? undefined : paymentStatus,
      pharmacyId: activePharmacyId,
    }),
    [dateFrom, dateTo, search, paymentMethod, customerType, paymentStatus, activePharmacyId],
  );

  const load = useCallback(async () => {
    if (!canRead) return;
    setIsLoading(true);
    try {
      setSales(await salesDeliveryApi.listSales(query));
      setError(null);
    } catch (err) {
      setSales([]);
      setError(errorText(err, 'The invoices could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canRead, query]);

  useDebouncedLoadEffect(load, [load], 300);

  const invoices = useMemo(() => invoicesOnly(sales), [sales]);
  const shown = useMemo(
    () => sortInvoices(filterByPaymentStatus(invoices, paymentStatus), sort),
    [invoices, paymentStatus, sort],
  );
  const totals = useMemo(() => invoiceTotals(shown), [shown]);
  const paged = usePagedRows(shown, `${JSON.stringify(query)}|${paymentStatus}|${sort.column}:${sort.direction}`);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as InvoiceSortColumn, INVOICE_SORT_DIRECTIONS));

  const downloadPdf = useCallback(
    (sale: PosSale) =>
      void toast.run(() => downloadSaleInvoicePdf({ saleId: sale.id, fileName: invoiceNumberOf(sale).replace(/[\/]+/g, '-') }), {
        success: 'Invoice downloaded.',
        failure: 'Invoice unavailable.',
      }),
    [toast],
  );

  const isFiltered =
    search.trim() !== '' ||
    paymentMethod !== '' ||
    customerType !== '' ||
    paymentStatus !== 'All' ||
    dateFrom !== daysAgoIso(30) ||
    dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
    setSearch('');
    setPaymentMethod('');
    setCustomerType('');
    setPaymentStatus('All');
  };

  const columns = useMemo<ColumnDef<PosSale>[]>(
    () => [
      {
        id: 'invoice',
        header: 'Invoice',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{invoiceNumberOf(sale)}</div>
            {sale.invoiceNumber && sale.invoiceNumber !== sale.code && (
              <div className="text-[11px] text-muted-foreground">{sale.code}</div>
            )}
          </>
        ),
      },
      {
        id: 'date',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-muted-foreground whitespace-nowrap' },
        cell: ({ row: { original: sale } }) => formatDateTime(sale.createdAt),
      },
      {
        id: 'customer',
        header: 'Customer',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div className="font-semibold">{sale.customerName}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {sale.customerMobile ?? '—'}
              {sale.patientNumber ? ` • ${sale.patientNumber}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'amount',
        header: 'Amount',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div>{money(sale.totalAmount)}</div>
            <SaleReturnLine sale={sale} />
          </>
        ),
      },
      {
        id: 'paid',
        header: 'Paid',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div>{money(sale.paidAmount)}</div>
            <PaymentBreakdown sale={sale} className="block text-[11px] text-muted-foreground" />
          </>
        ),
      },
      {
        id: 'due',
        header: 'Due',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-warning-emphasis' },
        cell: ({ row: { original: sale } }) => (sale.dueAmount > 0 ? money(sale.dueAmount) : '—'),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: sale } }) => (
          <>
            <StatusChip tone={paymentStatusTone(sale.paymentStatus)}>{sale.paymentStatus}</StatusChip>
            {sale.statusLabel && sale.statusLabel !== sale.kind && (
              <div className="text-[11px] text-muted-foreground mt-0.5">{sale.statusLabel}</div>
            )}
          </>
        ),
      },
      dateModifiedColumn<PosSale>((sale) => sale.updatedAt ?? sale.createdAt, {
        id: 'updated',
        sortable: true,
      }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: sale } }) => (
          <RowActions
            label={`Actions for ${invoiceNumberOf(sale)}`}
            actions={[
              { label: 'View / reprint', icon: Printer, onSelect: () => setPrinting(sale) },
              { label: 'Download PDF', icon: FileDown, onSelect: () => downloadPdf(sale) },
              {
                label: 'Send to customer',
                icon: Send,
                onSelect: () => setSending(sale),
                disabled: !sale.invoiceNumber,
                title: sale.invoiceNumber ? 'Send on WhatsApp or email' : 'No invoice number yet',
              },
              {
                label: 'Collect due',
                icon: IndianRupee,
                separatorBefore: true,
                onSelect: () => setCollecting(sale),
                disabled: !(sale.dueAmount > 0),
                title: sale.dueAmount > 0 ? undefined : 'Nothing owed',
                hidden: !canCollect,
              },
              {
                label: 'Send payment link',
                icon: Link2,
                onSelect: () => setLinking(sale),
                disabled: !canSendPaymentLink(sale),
                title: canSendPaymentLink(sale) ? undefined : 'Nothing owed',
                hidden: !canCollect,
              },
              {
                // The counter's Sales Return, opened on this bill: its invoice,
                // customer and lines are already filled in.
                label: 'Raise a return',
                icon: RotateCcw,
                separatorBefore: true,
                onSelect: () =>
                  router.push(`/pos?tab=RETURN&bill=${encodeURIComponent(sale.invoiceNumber || sale.code)}`),
                hidden: !canReturn,
              },
            ]}
          />
        ),
      },
    ],
    [canCollect, canReturn, downloadPdf, router],
  );

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open invoices', currentUser?.role, [
          'tenant:pharmacy.dispensing:issue',
          'tenant:nav.pharmacy.sales-records:read',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={FileText}
        title="Invoices"
        subtitle="Every counter bill as the tax invoice the customer holds: reprint, download, send or collect what is owed."
        actions={
          <button
            onClick={() =>
              void toast.run(
                () =>
                  posApi.exportSales({
                    dateFrom,
                    dateTo,
                    kind: 'Sale',
                    search: search.trim(),
                    paymentMethod,
                    customerType,
                    pharmacyId: activePharmacyId,
                  }),
                { success: (name) => `Exported ${name}.`, failure: 'Export failed.' },
              )
            }
            className={smallButtonClass.secondary}
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile label="Invoices" value={count(totals.count)} />
        <KpiTile label="Billed" value={moneyWhole(totals.billed)} tone="text-primary-emphasis" />
        <KpiTile label="Collected" value={moneyWhole(totals.paid)} tone="text-success-emphasis" />
        <KpiTile label="Still owed" value={moneyWhole(totals.due)} tone="text-warning-emphasis" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Invoice number, customer or mobile…"
          filters={
            <>
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo}
                  onChange={(event) => setDateFrom(event.target.value)}
                  aria-label="From date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
                to
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom}
                  onChange={(event) => setDateTo(event.target.value)}
                  aria-label="To date"
                  className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
                />
              </div>
              <DataTableFilter
                label="Payment method"
                value={paymentMethod}
                onChange={setPaymentMethod}
                options={TENDER_OPTIONS}
                className="w-full sm:w-36"
              />
              <DataTableFilter
                label="Customer type"
                value={customerType}
                onChange={setCustomerType}
                options={CUSTOMER_OPTIONS}
                className="w-full sm:w-36"
              />
              <DataTableFilter
                label="Payment status"
                value={paymentStatus}
                onChange={(value) => setPaymentStatus(value as PaymentStatusFilter)}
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
          getRowId={(sale) => sale.id}
          loading={isLoading}
          noun="invoices"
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
            ) : invoices.length === 0 ? (
              'No invoices in this window.'
            ) : (
              'No invoice has that status.'
            )
          }
          footerContent={
            sales.length >= SALES_LIST_LIMIT ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest {count(SALES_LIST_LIMIT)} bills - narrow the dates or search to see
                older ones. The figures above count only these.
              </p>
            ) : undefined
          }
        />
      </div>

      <ThermalPrintModal
        isOpen={Boolean(printing)}
        onClose={() => setPrinting(null)}
        sale={printing}
        tenderBreakdown={null}
      />
      {sending && <SendInvoiceModal sale={sending} onClose={() => setSending(null)} />}
      {linking && <PaymentLinkModal sale={linking} onClose={() => setLinking(null)} />}
      {collecting && (
        <PosCollectDueModal
          sale={collecting}
          onClose={() => setCollecting(null)}
          onDone={() => {
            setCollecting(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
