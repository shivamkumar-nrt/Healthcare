'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, IndianRupee, Link2, Printer, Send } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import type { PosSale } from '@/lib/pharmacyApi';
import { SALES_LIST_LIMIT, salesDeliveryApi } from '@/lib/api/salesDeliveryApi';
import {
  ageInDays,
  dueAgeing,
  INVOICE_SORT_DIRECTIONS,
  invoiceNumberOf,
  invoiceTotals,
  outstandingDues,
  sortInvoices,
  type InvoiceSortColumn,
} from '@/lib/salesDelivery';
import { count, daysAgoIso, formatDate, money, moneyWhole, todayIso } from '@/lib/format';
import { toggleSort, type TableSort } from '@/lib/tableSort';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { usePersistentSort } from '@/lib/usePersistentSort';
import PosCollectDueModal from '@/components/PosCollectDueModal';
import PaymentLinkModal from '@/components/PaymentLinkModal';
import ThermalPrintModal from '@/components/ThermalPrintModal';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { inputClass } from '@/components/ui/form';
import { errorText, KpiTile, SendInvoiceModal } from '../invoices/_parts';

const DUES_DEFAULT_SORT: TableSort<InvoiceSortColumn> = { column: 'updated', direction: 'DESC' };

/**
 * Bills still owing money, last changed first (a header click sorts by bill
 * date to read them oldest first; the choice is remembered).
 *
 * `GET pos/sales?dueOnly=true` returns only bills with money still owed
 * (`dueAmount > 0`), so the API's 500-row page is spent on dues alone.
 * `outstandingDues` still drops non-invoice rows and sub-paisa residue. The
 * window defaults to 90 days; a due older than that needs the dates widened,
 * and the footer says when even the dues filled the page.
 */
export default function DuesTab() {
  const { activePharmacyId, hasAccess } = useRBAC();
  // Collecting is a counter action (`pos/sales/:id/payments` takes dispensing:issue).
  const canCollect = hasAccess('CAN_CREATE_POS_BILL');

  const [dateFrom, setDateFrom] = useState(daysAgoIso(90));
  const [dateTo, setDateTo] = useState(todayIso());
  const [search, setSearch] = useState('');
  const [sort, setSort] = usePersistentSort('sales.payments.dues', DUES_DEFAULT_SORT, INVOICE_SORT_DIRECTIONS);

  const [sales, setSales] = useState<PosSale[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [collecting, setCollecting] = useState<PosSale | null>(null);
  const [printing, setPrinting] = useState<PosSale | null>(null);
  const [sending, setSending] = useState<PosSale | null>(null);
  const [linking, setLinking] = useState<PosSale | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setSales(
        await salesDeliveryApi.listSales({
          dateFrom,
          dateTo,
          kind: 'Sale',
          dueOnly: true,
          limit: SALES_LIST_LIMIT,
          search: search.trim(),
          pharmacyId: activePharmacyId,
        }),
      );
      setError(null);
    } catch (err) {
      setSales([]);
      setError(errorText(err, 'The bills could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, search, activePharmacyId]);

  useDebouncedLoadEffect(load, [load], 300);

  const dues = useMemo(() => outstandingDues(sales), [sales]);
  const shown = useMemo(() => sortInvoices(dues, sort), [dues, sort]);
  const totals = useMemo(() => invoiceTotals(dues), [dues]);
  const ageing = useMemo(() => dueAgeing(dues), [dues]);
  const paged = usePagedRows(shown, `${dateFrom}|${dateTo}|${search.trim()}|${activePharmacyId ?? ''}`);

  const onSort = (column: string) =>
    setSort((current) => toggleSort(current, column as InvoiceSortColumn, INVOICE_SORT_DIRECTIONS));

  const isFiltered = search.trim() !== '' || dateFrom !== daysAgoIso(90) || dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(daysAgoIso(90));
    setDateTo(todayIso());
    setSearch('');
  };

  const columns = useMemo<ColumnDef<PosSale>[]>(
    () => [
      {
        id: 'invoice',
        header: 'Invoice',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-primary-emphasis font-bold' },
        cell: ({ row: { original: sale } }) => invoiceNumberOf(sale),
      },
      {
        id: 'date',
        header: 'Billed',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: sale } }) => {
          const age = ageInDays(sale.createdAt);
          return (
            <>
              {formatDate(sale.createdAt)}
              <div
                className={`text-[11px] ${
                  age > 60 ? 'text-danger-emphasis' : age > 30 ? 'text-warning-emphasis' : 'text-muted-foreground'
                }`}
              >
                {age === 0 ? 'today' : `${count(age)} days`}
              </div>
            </>
          );
        },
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
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: sale } }) => money(sale.totalAmount),
      },
      {
        id: 'paid',
        header: 'Paid',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: sale } }) => money(sale.paidAmount),
      },
      {
        id: 'due',
        header: 'Due',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-warning-emphasis' },
        cell: ({ row: { original: sale } }) => money(sale.dueAmount),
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
              { label: 'Collect', icon: IndianRupee, onSelect: () => setCollecting(sale), hidden: !canCollect },
              // Same grant as Collect: `pos/sales/:id/payment-link` takes dispensing:issue.
              {
                label: 'Send payment link',
                icon: Link2,
                onSelect: () => setLinking(sale),
                hidden: !canCollect,
              },
              {
                label: 'View / reprint',
                icon: Printer,
                separatorBefore: canCollect,
                onSelect: () => setPrinting(sale),
              },
              {
                label: 'Send invoice',
                icon: Send,
                onSelect: () => setSending(sale),
                disabled: !sale.invoiceNumber,
                title: sale.invoiceNumber ? 'Send the invoice as a reminder' : 'No invoice number yet',
              },
            ]}
          />
        ),
      },
    ],
    [canCollect],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile
          label="Outstanding"
          value={moneyWhole(totals.due)}
          tone="text-warning-emphasis"
          hint={`${count(totals.count)} bills`}
        />
        <KpiTile label="Up to 30 days" value={moneyWhole(ageing.upTo30)} />
        <KpiTile label="31 to 60 days" value={moneyWhole(ageing.upTo60)} tone="text-warning-emphasis" />
        <KpiTile label="Over 60 days" value={moneyWhole(ageing.over60)} tone="text-danger-emphasis" />
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Invoice number, customer or mobile…"
          filters={
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Billed
              <input
                type="date"
                value={dateFrom}
                max={dateTo}
                onChange={(event) => setDateFrom(event.target.value)}
                aria-label="Billed from"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
              to
              <input
                type="date"
                value={dateTo}
                min={dateFrom}
                onChange={(event) => setDateTo(event.target.value)}
                aria-label="Billed to"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
            </div>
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
          noun="bills"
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
            ) : (
              'Nothing is owed on bills in this window.'
            )
          }
          footerContent={
            sales.length >= SALES_LIST_LIMIT ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest {count(SALES_LIST_LIMIT)} bills with dues in this window - narrow
                the dates to be sure nothing older is missed.
              </p>
            ) : undefined
          }
        />
      </div>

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
      <ThermalPrintModal
        isOpen={Boolean(printing)}
        onClose={() => setPrinting(null)}
        sale={printing}
        tenderBreakdown={null}
      />
      {sending && <SendInvoiceModal sale={sending} onClose={() => setSending(null)} />}
      {linking && <PaymentLinkModal sale={linking} onClose={() => setLinking(null)} />}
    </div>
  );
}
