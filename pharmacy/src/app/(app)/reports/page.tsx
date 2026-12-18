'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import {
  BarChart3,
  Download,
  Eye,
  FileText,
  Lock,
  Printer,
  TrendingUp,
  User,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { posApi, PosSale, PosSalesDashboard } from '@/lib/pharmacyApi';
import { downloadSaleInvoicePdf } from '@/lib/invoicePdf';
import { count, daysAgoIso, formatDateTime, money, moneyWhole, showQty, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Modal, buttonClass, inputClass } from '@/components/ui/form';
import { PaymentBreakdown, paymentText } from '@/components/PaymentBreakdown';
import { SaleReturnLine } from '@/components/SaleReturnLine';

type Tab = 'LOGS' | 'ANALYTICS';

const STATUS_TONE: Record<string, string> = {
  Paid: 'bg-success/20 text-success-emphasis border-success/40',
  Partial: 'bg-warning/20 text-warning-emphasis border-warning/40',
  Pending: 'bg-danger/20 text-danger-emphasis border-danger/40',
};

/**
 * Sales history, two ways.
 *
 * The log is what a counter or an auditor searches — one row per bill, with
 * the invoice behind it. The analytics tab is the same data aggregated by the
 * backend, so the two can never disagree about a month's revenue.
 */
/** The most bills `GET pharmacy/pos/sales` returns in one call. */
const SALES_LIST_LIMIT = 500;

/** The bill log's sort: Date modified, newest first, remembered in this browser. */
type BillColumn = 'updatedAt';
const BILL_DIRECTIONS: SortDirections<BillColumn> = { updatedAt: 'DESC' };
const BILL_DEFAULT_SORT: TableSort<BillColumn> = { column: 'updatedAt', direction: 'DESC' };
const modifiedTime = (sale: PosSale) => Date.parse(sale.updatedAt ?? sale.createdAt) || 0;

const NO_TREND: PosSalesDashboard['trend'] = [];
const NO_TOP_SELLERS: PosSalesDashboard['topMedicines'] = [];

export default function ReportsPage() {
  const { activePharmacyId, hasAccess } = useRBAC();
  const toast = useToast();

  const canSeeLogs = hasAccess('CAN_VIEW_PATIENT_LOGS');
  const canSeeAnalytics = hasAccess('CAN_VIEW_CONSOLIDATED_ANALYTICS');

  const [activeTab, setActiveTab] = useState<Tab>(canSeeLogs ? 'LOGS' : 'ANALYTICS');
  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [searchQuery, setSearchQuery] = useState('');

  const [sales, setSales] = useState<PosSale[]>([]);
  const [dashboard, setDashboard] = useState<PosSalesDashboard | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [expanded, setExpanded] = useState<PosSale | null>(null);

  const scope = activePharmacyId ? { pharmacyId: activePharmacyId } : {};

  const load = useCallback(async () => {
    setIsLoading(true);
    const [saleRows, dashboardData] = await Promise.all([
      canSeeLogs
        ? posApi.listSales({
            dateFrom,
            dateTo,
            limit: SALES_LIST_LIMIT,
            ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
            ...scope,
          })
        : Promise.resolve([]),
      canSeeAnalytics ? posApi.dashboard({ dateFrom, dateTo, ...scope }) : Promise.resolve(null),
    ]);
    setSales(saleRows);
    setDashboard(dashboardData);
    setIsLoading(false);
    // `scope` is derived from activePharmacyId, which is in the dep list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeLogs, canSeeAnalytics, dateFrom, dateTo, searchQuery, activePharmacyId]);

  useDebouncedLoadEffect(load, [load], 300);

  const filterKey = `${dateFrom}|${dateTo}|${activePharmacyId ?? ''}`;
  const [sort, setSort] = usePersistentSort('reports.bills', BILL_DEFAULT_SORT, BILL_DIRECTIONS);
  const sortedSales = useMemo(() => {
    const factor = sort.direction === 'ASC' ? 1 : -1;
    return [...sales].sort((a, b) => factor * (modifiedTime(a) - modifiedTime(b)));
  }, [sales, sort]);
  const paged = usePagedRows(sortedSales, `${filterKey}|${searchQuery.trim()}|${sort.column}|${sort.direction}`);
  const trend = usePagedRows(dashboard?.trend ?? NO_TREND, filterKey, 15);
  const topSellers = usePagedRows(dashboard?.topMedicines ?? NO_TOP_SELLERS, filterKey, 10);

  const openInvoice = useCallback(async (sale: PosSale) => {
    if (sale.items?.length) {
      setExpanded(sale);
      return;
    }
    const full = await posApi.getSale(sale.id).catch(() => null);
    setExpanded(full ?? sale);
  }, []);

  const downloadInvoice = useCallback(
    (sale: PosSale) =>
      void toast.run(() => downloadSaleInvoicePdf({ saleId: sale.id, fileName: sale.code }), {
        success: 'Invoice downloaded.',
        failure: 'Invoice unavailable.',
      }),
    [toast],
  );

  const isFiltered = searchQuery.trim() !== '' || dateFrom !== daysAgoIso(30) || dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(daysAgoIso(30));
    setDateTo(todayIso());
    setSearchQuery('');
  };

  const columns = useMemo<ColumnDef<PosSale>[]>(
    () => [
      {
        id: 'invoice',
        header: 'Invoice',
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div className="text-primary-emphasis font-bold">{sale.invoiceNumber || sale.code}</div>
            <div className="text-[11px] text-muted-foreground">{formatDateTime(sale.createdAt)}</div>
          </>
        ),
      },
      {
        id: 'customer',
        header: 'Customer',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div className="font-semibold text-foreground">{sale.customerName}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">
              {sale.customerMobile ?? '—'}
              {sale.patientNumber ? ` • ${sale.patientNumber}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'items',
        header: 'Items',
        meta: { align: 'center', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: sale } }) => count(sale.itemCount),
      },
      {
        id: 'payment',
        header: 'Payment',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: sale } }) => <PaymentBreakdown sale={sale} className="text-xs" />,
      },
      {
        id: 'discount',
        header: 'Discount',
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: sale } }) => (sale.discountAmount > 0 ? `-${money(sale.discountAmount)}` : '—'),
      },
      {
        id: 'net',
        header: 'Net',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: sale } }) => (
          <>
            <div>{money(sale.totalAmount)}</div>
            <SaleReturnLine sale={sale} />
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: sale } }) => (
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-black ${
              STATUS_TONE[sale.paymentStatus] ?? 'bg-muted text-foreground border-border'
            }`}
          >
            {sale.statusLabel || sale.paymentStatus}
          </span>
        ),
      },
      dateModifiedColumn<PosSale>((sale) => sale.updatedAt ?? sale.createdAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: sale } }) => (
          <RowActions
            label={`Actions for ${sale.invoiceNumber || sale.code}`}
            actions={[
              { label: 'View bill', icon: Eye, onSelect: () => void openInvoice(sale) },
              { label: 'Download invoice', icon: Printer, onSelect: () => downloadInvoice(sale) },
            ]}
          />
        ),
      },
    ],
    [openInvoice, downloadInvoice],
  );

  if (!canSeeLogs && !canSeeAnalytics) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">Sales reporting is not part of your role</h2>
      </div>
    );
  }

  const kpis = dashboard?.kpis;

  return (
    <div className="space-y-5 select-none relative">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
            <FileText className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-foreground">Sales logs &amp; analytics</h1>
            <p className="text-xs text-muted-foreground">
              Every bill raised at the counter, and what it adds up to.
            </p>
          </div>
        </div>

        <div className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border">
          {canSeeLogs && (
            <button
              onClick={() => setActiveTab('LOGS')}
              className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'LOGS'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <User className="w-4 h-4" /> Bill log
            </button>
          )}
          {canSeeAnalytics && (
            <button
              onClick={() => setActiveTab('ANALYTICS')}
              className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                activeTab === 'ANALYTICS'
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <BarChart3 className="w-4 h-4" /> Analytics
            </button>
          )}
        </div>
      </div>

      {/* Filters: the window for both tabs; the search is the bill log's. */}
      <DataTableToolbar
        search={searchQuery}
        onSearchChange={activeTab === 'LOGS' ? setSearchQuery : undefined}
        searchPlaceholder="Invoice number, patient or mobile…"
        filters={
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="From date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
            to
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="To date"
              className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
            />
          </div>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
        actions={
          // pos/sales/export takes dispensing:issue or sales-records:read.
          canSeeLogs && (
            <button
              onClick={() =>
                void toast.run(
                  () => posApi.exportSales({ dateFrom, dateTo, ...scope }),
                  { success: (name) => `Exported ${name}.`, failure: 'Export failed.' },
                )
              }
              className={buttonClass.secondary}
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
          )
        }
      />

      {activeTab === 'ANALYTICS' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              { label: 'Net sales', value: kpis?.netSales, tone: 'text-primary-emphasis' },
              { label: 'Collected', value: kpis?.collectedAmount, tone: 'text-success-emphasis' },
              { label: 'Outstanding', value: kpis?.dueAmount, tone: 'text-warning-emphasis' },
              { label: 'GST collected', value: kpis?.totalTaxPaid, tone: 'text-info-emphasis' },
            ].map((card) => (
              <div
                key={card.label}
                className="glass-card p-4 rounded-2xl border border-border bg-card"
              >
                <div className="text-[11px] font-semibold text-muted-foreground">
                  {card.label}
                </div>
                <div className={`text-lg font-black mt-1 tabular-nums ${card.tone}`}>
                  {card.value === undefined ? '—' : moneyWhole(card.value)}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            {[
              { label: 'Bills', value: kpis ? count(kpis.billCount) : '—' },
              { label: 'Average bill', value: kpis ? money(kpis.averageBillValue) : '—' },
              { label: 'Discount given', value: kpis ? money(kpis.totalDiscountGiven) : '—' },
              { label: 'Held bills', value: kpis ? count(kpis.heldBillCount) : '—' },
            ].map((card) => (
              <div
                key={card.label}
                className="glass-card p-4 rounded-2xl border border-border bg-card"
              >
                <div className="text-[11px] font-semibold text-muted-foreground">
                  {card.label}
                </div>
                <div className="text-lg font-black mt-1 tabular-nums text-foreground">{card.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs">
              <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 mb-2 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-primary-emphasis" /> Daily trend
              </h3>
              {(dashboard?.trend ?? []).length === 0 ? (
                <p className="py-8 text-center text-muted-foreground">No sales in this window.</p>
              ) : (
                <div className="space-y-1 max-h-72 overflow-y-auto tabular-nums">
                  {trend.pageRows.map((point) => (
                    <div
                      key={point.date}
                      className="flex items-center justify-between gap-2 py-1 border-b border-border"
                    >
                      <span className="text-muted-foreground">{point.date}</span>
                      <span className="text-foreground">{count(point.billCount)} bills</span>
                      <span className="text-primary-emphasis font-bold">{money(point.netSales)}</span>
                    </div>
                  ))}
                  <Pagination
                    page={trend.page}
                    pageSize={trend.pageSize}
                    total={trend.total}
                    onPageChange={trend.setPage}
                    noun="days"
                    variant="compact"
                    hideWhenSinglePage
                  />
                </div>
              )}
            </div>

            <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-4">
              <div>
                <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 mb-2">
                  Payment split
                </h3>
                {(dashboard?.paymentMethodBreakdown ?? []).length === 0 ? (
                  <p className="py-3 text-center text-muted-foreground">No data.</p>
                ) : (
                  <div className="space-y-1 tabular-nums">
                    {dashboard?.paymentMethodBreakdown.map((row) => (
                      <div key={row.label} className="flex justify-between gap-2">
                        <span className="text-foreground">{row.label}</span>
                        <span className="text-muted-foreground">{count(row.count)} bills</span>
                        <span className="text-primary-emphasis font-bold">{money(row.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 mb-2">
                  Top sellers
                </h3>
                {(dashboard?.topMedicines ?? []).length === 0 ? (
                  <p className="py-3 text-center text-muted-foreground">No data.</p>
                ) : (
                  <div className="space-y-1 tabular-nums max-h-40 overflow-y-auto">
                    {topSellers.pageRows.map((row) => (
                      <div key={row.medicineId} className="flex justify-between gap-2">
                        <span className="text-foreground truncate">{row.medicineName}</span>
                        <span className="text-muted-foreground shrink-0 whitespace-nowrap">
                          {showQty(row.qty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}
                        </span>
                        <span className="text-primary-emphasis font-bold shrink-0">
                          {money(row.amount)}
                        </span>
                      </div>
                    ))}
                    <Pagination
                      page={topSellers.page}
                      pageSize={topSellers.pageSize}
                      total={topSellers.total}
                      onPageChange={topSellers.setPage}
                      noun="medicines"
                      variant="compact"
                      hideWhenSinglePage
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(sale) => sale.id}
          onRowClick={(sale) => void openInvoice(sale)}
          loading={isLoading}
          loadingText="Loading bills…"
          noun="bills"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={(column) => setSort((current) => toggleSort(current, column as BillColumn, BILL_DIRECTIONS))}
          emptyState="No bills in this window."
          footerContent={
            sales.length >= SALES_LIST_LIMIT ? (
              <p className="text-center text-[11px] text-muted-foreground">
                Showing the latest {count(SALES_LIST_LIMIT)} entries — narrow the dates or search to see
                older ones. The totals above count every bill.
              </p>
            ) : undefined
          }
        />
      )}

      {expanded && (
        <Modal
          title={expanded.invoiceNumber || expanded.code}
          description={
            <span className="tabular-nums">
              {expanded.customerName} &bull; {formatDateTime(expanded.createdAt)} &bull;{' '}
              {paymentText(expanded)}
            </span>
          }
          icon={FileText}
          size="lg"
          onClose={() => setExpanded(null)}
          footer={
            <>
              <Link
                href={`/pos?tab=RETURN&bill=${encodeURIComponent(expanded.invoiceNumber || expanded.code)}`}
                className={`${buttonClass.secondary} text-danger-emphasis`}
              >
                Raise a return
              </Link>
              <button onClick={() => downloadInvoice(expanded)} className={buttonClass.primary}>
                <Printer className="h-4 w-4" /> Download invoice
              </button>
            </>
          }
        >
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="text-xs font-semibold text-muted-foreground border-b border-border">
                <th className="py-2">Item</th>
                <th className="py-2">Batch</th>
                <th className="py-2 text-right">Qty</th>
                <th className="py-2 text-right">Rate</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(expanded.items ?? []).map((line) => (
                <tr key={line.id} className="text-foreground">
                  <td className="py-2">{line.medicineName}</td>
                  <td className="py-2 tabular-nums text-primary-emphasis">{line.batchNo ?? '—'}</td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">
                    {showQty(line.qty, { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel })}
                  </td>
                  <td className="py-2 text-right tabular-nums">{money(line.unitPrice)}</td>
                  <td className="py-2 text-right tabular-nums font-bold">
                    {money(line.totalAmount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 flex justify-between border-t border-border pt-3 text-[13px] tabular-nums">
            <span className="text-muted-foreground">
              Subtotal {money(expanded.subtotal)} &bull; GST {money(expanded.gstAmount)}
            </span>
            <span className="text-base font-bold text-primary-emphasis">{money(expanded.totalAmount)}</span>
          </div>
        </Modal>
      )}
    </div>
  );
}
