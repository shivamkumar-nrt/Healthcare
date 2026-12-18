'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeftRight,
  Calendar,
  CreditCard,
  Filter,
  History,
  LayoutGrid,
  PieChart,
  ShoppingBag,
  ShoppingCart,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  BatchRegisterRow,
  inventoryApi,
  MedicineSummary,
  operationsApi,
  posApi,
  PosSale,
  PosSalesDashboard,
  StockTransferRow,
  transferSourceName,
} from '@/lib/pharmacyApi';
import { count, formatDate, money, moneyWhole, showQty, startOfMonthIso, todayIso } from '@/lib/format';
import { shares, stockStatusParts } from '@/lib/dashboardMetrics';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usesInternalSupply } from '@/lib/stockSupplyMode';
import { supplyApi } from '@/lib/api/supplyApi';
import { Donut } from './ui/charts';
import MoreShortcutsModal from './MoreShortcutsModal';

/**
 * One movement on the road: a transfer between pharmacies when the clinic runs
 * no warehouse, a dispatch note from the godown or hub when it does.
 */
interface InTransitRow {
  id: string;
  code: string;
  from: string;
  to: string;
  dispatchedAt: string | null;
  status: string;
}

function fromTransfer(transfer: StockTransferRow): InTransitRow {
  return {
    id: transfer.id,
    // Never fall back to the id: it is a database UUID.
    code: transfer.code ?? '—',
    from: transferSourceName(transfer),
    to: transfer.destinationPharmacy?.name ?? '—',
    dispatchedAt: transfer.dispatchedAt ?? null,
    status: transfer.status ?? 'In transit',
  };
}

/** The design's alert window for expiries. */
const EXPIRY_WINDOW_DAYS = 90;
const TOP_SELLERS = 5;
const RECENT_BILLS = 4;
const EXPIRY_ROWS = 5;

const RANK_CHIPS = [
  'bg-primary/15 text-primary-emphasis',
  'bg-muted text-foreground',
  'bg-muted text-foreground',
  'bg-muted text-muted-foreground',
  'bg-muted text-muted-foreground',
];

const STOCK_COLOURS = ['#059669', '#f59e0b', '#f43f5e', '#8b5cf6'];
const PAYMENT_COLOURS = ['#059669', '#3b82f6', '#8b5cf6', '#f59e0b', '#14b8a6', '#f43f5e'];

/** Days left, coloured as the design's expiry chips: red under 45, amber under 60, teal beyond. */
function daysChip(days: number): string {
  if (days < 45) return 'bg-danger/15 text-danger-emphasis';
  if (days < 60) return 'bg-warning/15 text-warning-emphasis';
  return 'bg-success/15 text-success-emphasis';
}

/**
 * The 23-11-2026 dashboard: a welcome line, the five jobs started most, the
 * month's best sellers and the latest bills, then stock status, the nearest
 * expiries and how the month was paid. The day's money lives in More
 * Shortcuts. Every figure is live and shown only to roles that may read it.
 */
export default function DashboardView() {
  const { currentUser, activePharmacyId, hasAccess, usesCounters, stockSupplyMode } = useRBAC();
  const internalSupply = usesInternalSupply(stockSupplyMode);
  const movementsHref = internalSupply ? '/supply' : '/transfers';

  const canSeeSales = hasAccess('CAN_VIEW_CONSOLIDATED_ANALYTICS') || hasAccess('CAN_CREATE_POS_BILL');
  const canBill = hasAccess('CAN_CREATE_POS_BILL');
  const canBuy = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canSeeStock = hasAccess('CAN_MANAGE_INVENTORY');
  const canSeePayments = hasAccess('CAN_RECORD_PAYMENTS') || hasAccess('CAN_VIEW_ACCOUNTING');
  const canSeeArrivals = hasAccess('CAN_MANAGE_BRANCHES') && hasAccess('CAN_MANAGE_STOCK') && usesCounters;

  const [isLoading, setIsLoading] = useState(true);
  const [dashboard, setDashboard] = useState<PosSalesDashboard | null>(null);
  const [summary, setSummary] = useState<MedicineSummary | null>(null);
  const [recent, setRecent] = useState<PosSale[]>([]);
  const [expiring, setExpiring] = useState<BatchRegisterRow[]>([]);
  const [transfers, setTransfers] = useState<InTransitRow[]>([]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    const scope = activePharmacyId ? { pharmacyId: activePharmacyId } : {};

    const [salesData, summaryData, bills, register, inTransit] = await Promise.all([
      canSeeSales
        ? posApi.dashboard({ dateFrom: startOfMonthIso(), dateTo: todayIso(), ...scope })
        : Promise.resolve(null),
      canSeeStock ? inventoryApi.summary() : Promise.resolve(null),
      canSeeSales ? posApi.listSales({ limit: RECENT_BILLS, ...scope }) : Promise.resolve([]),
      // Already ordered by expiry server-side: the first rows are what goes next.
      canSeeStock
        ? inventoryApi
            .batchRegister({ ...scope, limit: EXPIRY_ROWS, page: 1 })
            .then((page) => page.rows)
            .catch(() => [])
        : Promise.resolve([]),
      !canSeeArrivals
        ? Promise.resolve([])
        : internalSupply
          ? supplyApi
              .listDispatchNotes({ status: 'In Transit', ...scope })
              .then((notes) =>
                notes.map<InTransitRow>((note) => ({
                  id: note.id,
                  code: note.code,
                  from: note.sourceName,
                  to: note.destinationName,
                  dispatchedAt: note.dispatchedAt,
                  status: note.status,
                })),
              )
              .catch(() => [])
          : operationsApi
              .inTransitTransfers(activePharmacyId ? { destinationPharmacyId: activePharmacyId } : {})
              .then((rows) => rows.map(fromTransfer))
              .catch(() => []),
    ]);

    setDashboard(salesData);
    setSummary(summaryData);
    setRecent(bills.slice(0, RECENT_BILLS));
    setExpiring(register.filter((batch) => batch.daysToExpiry <= EXPIRY_WINDOW_DAYS));
    setTransfers(inTransit);
    setIsLoading(false);
  }, [activePharmacyId, canSeeSales, canSeeStock, canSeeArrivals, internalSupply]);

  useLoadEffect(load, [load]);

  const topSellers = (dashboard?.topMedicines ?? []).slice(0, TOP_SELLERS);
  const topTotals = topSellers.reduce(
    (sum, seller) => ({ amount: sum.amount + seller.amount, lines: sum.lines + 1 }),
    { amount: 0, lines: 0 },
  );

  const stockParts = useMemo(
    () =>
      summary
        ? stockStatusParts(summary).map((part, index) => ({ ...part, color: STOCK_COLOURS[index] }))
        : [],
    [summary],
  );
  const paymentShares = useMemo(
    () =>
      shares(
        (dashboard?.paymentMethodBreakdown ?? []).map((item) => ({ label: item.label, value: item.amount })),
      ).map((share, index) => ({ ...share, color: PAYMENT_COLOURS[index % PAYMENT_COLOURS.length] })),
    [dashboard],
  );

  const today = new Date();
  const dateChip = today.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const weekday = today.toLocaleDateString('en-IN', { weekday: 'long' });

  const shortcuts = [
    canBill && {
      href: '/pos',
      label: 'Sales (POS)',
      sub: 'Create Invoice',
      icon: ShoppingCart,
    },
    canBuy && {
      href: '/purchase',
      label: 'Purchase',
      sub: 'New Purchase',
      icon: ShoppingBag,
    },
    canSeeStock && {
      href: '/inventory',
      label: 'Filter Stock',
      sub: 'Check Inventory',
      icon: Filter,
    },
    canSeePayments && {
      href: '/analytics?report=payment',
      label: 'Payment Report',
      sub: 'Mode of Payment',
      icon: CreditCard,
    },
  ].filter(Boolean) as Array<{
    href: string;
    label: string;
    sub: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;

  return (
    <div className="space-y-4 select-none">
      {/* Welcome */}
      <div className="rd-hero-panel flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-6 rounded-sm border">
        <div>
          <div className="text-[11px] uppercase text-white/55 mb-1.5">Pharmacy overview</div>
          <h1 className="font-display text-2xl text-white">
            Welcome back, {currentUser?.name ?? 'there'}
          </h1>
        </div>
        <div className="px-3 py-1.5 border border-white/20 rounded-sm text-white font-mono text-xs flex items-center gap-1.5 self-start lg:self-auto">
          <Calendar className="w-3.5 h-3.5 text-white/60" />
          <span>
            {dateChip}, {weekday}
          </span>
        </div>
      </div>

      {/* Quick shortcuts */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {shortcuts.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group p-3 bg-card border border-border rounded-sm flex items-center gap-3 transition-colors text-left hover:border-foreground/25"
          >
            <span className="w-9 h-9 rounded-sm bg-muted text-primary-emphasis flex items-center justify-center shrink-0 transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
              <item.icon className="w-[18px] h-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-[13px] text-foreground truncate">{item.label}</span>
              <span className="block text-[10px] uppercase text-muted-foreground truncate">{item.sub}</span>
            </span>
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setShortcutsOpen(true)}
          className="rd-btn p-3 bg-primary border border-transparent text-primary-foreground rounded-sm flex items-center justify-between gap-2 font-medium text-xs"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-sm bg-white/20 flex items-center justify-center shrink-0">
              <LayoutGrid className="w-4 h-4" />
            </span>
            <span className="text-left min-w-0">
              <span className="block text-[13px] font-medium truncate">More Shortcuts</span>
              <span className="block text-[10px] font-normal opacity-80 truncate">11 Metrics Inside</span>
            </span>
          </span>
          <span className="px-2 py-0.5 border border-current text-[10px] rounded-sm uppercase shrink-0">
            View
          </span>
        </button>
      </div>

      {/* Row 1: best sellers and latest bills */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-card rounded-sm border border-border flex flex-col justify-between overflow-hidden">
          <div className="p-4">
            <div className="flex items-center justify-between mb-3 border-b border-border pb-2">
              <h2 className="text-[11px] uppercase text-foreground flex items-center gap-2">
                <Trophy className="w-4 h-4 text-warning-emphasis" />
                <span>Top Selling Products</span>
                <span className="text-[10px] normal-case font-sans font-normal text-muted-foreground">(This Month)</span>
              </h2>
              {canSeeStock && (
                <Link href="/inventory/ledger" className="text-[11px] font-medium text-primary-emphasis hover:underline">
                  View Stock Ledger
                </Link>
              )}
            </div>
            <div className="space-y-1 text-xs">
              {topSellers.length === 0 ? (
                <p className="py-6 text-center text-muted-foreground">
                  {isLoading ? 'Loading…' : canSeeSales ? 'No sales this month yet.' : '—'}
                </p>
              ) : (
                topSellers.map((seller, index) => (
                  <div
                    key={seller.medicineId}
                    className="flex justify-between items-center gap-3 p-2 rounded-sm hover:bg-muted transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-sm font-mono font-medium text-[11px] flex items-center justify-center shrink-0 ${RANK_CHIPS[index]}`}
                      >
                        {index + 1}
                      </span>
                      <span className="font-bold text-foreground truncate">{seller.medicineName}</span>
                    </div>
                    <span className="font-mono text-muted-foreground text-right whitespace-nowrap">
                      {showQty(seller.qty, {
                        unitsPerPack: seller.unitsPerPurchaseUnit,
                        packLabel: seller.purchaseUnitLabel,
                        unitLabel: seller.salesUnitLabel,
                      })}{' '}
                      sold &bull; <strong className="text-foreground font-extrabold">{money(seller.amount)}</strong>
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
          {topSellers.length > 0 && (
            <div className="px-4 py-3 border-t border-border flex justify-between font-bold text-xs bg-muted">
              <span className="text-foreground">Total Top Items Turnover</span>
              <span className="font-mono text-success-emphasis font-semibold">
                {count(topTotals.lines)} items &bull; {money(topTotals.amount)}
              </span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-card p-4 rounded-sm border border-border space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-[11px] uppercase text-foreground flex items-center gap-2">
              <History className="w-4 h-4 text-success-emphasis" />
              <span>Recent Transactions Log</span>
            </h2>
            {hasAccess('CAN_VIEW_PATIENT_LOGS') && (
              <Link href="/sales/invoices" className="text-[11px] font-medium text-primary-emphasis hover:underline">
                View All Invoices
              </Link>
            )}
          </div>
          <div className="space-y-2.5 text-xs">
            {recent.length === 0 ? (
              <p className="py-6 text-center text-muted-foreground">
                {isLoading ? 'Loading…' : canSeeSales ? 'No bills yet.' : '—'}
              </p>
            ) : (
              recent.map((sale) => {
                const paid = sale.paymentStatus === 'Paid';
                return (
                  <div
                    key={sale.id}
                    className="p-2.5 bg-muted/60 rounded-sm border border-border flex justify-between items-center gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-foreground flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${paid ? 'bg-success' : 'bg-warning'}`} />
                        <span className="truncate">{sale.invoiceNumber ?? sale.code}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                        {sale.customerName || 'Walk-in Customer'}
                        {sale.patientNumber ? ` (Pt. ${sale.patientNumber})` : ''} &bull; {formatDate(sale.createdAt)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-semibold text-success-emphasis">{money(sale.totalAmount)}</div>
                      <span
                        className={`text-[10px] font-medium px-1.5 py-0.5 rounded-sm ${
                          paid ? 'bg-success/15 text-success-emphasis' : 'bg-warning/15 text-warning-emphasis'
                        }`}
                      >
                        {paid ? `${sale.paymentLabel ?? sale.paymentMethod} Paid` : sale.statusLabel}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Row 2: stock status, expiries, payment modes */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 bg-card p-4 rounded-sm border border-border flex flex-col justify-between">
          <div>
            <h2 className="text-[11px] uppercase text-foreground mb-2 flex items-center gap-2">
              <PieChart className="w-4 h-4 text-[var(--module-stocks)]" />
              <span>Stock Status Summary</span>
            </h2>
            <div className="min-h-44 py-3 mb-2 flex items-center justify-center">
              {summary ? (
                <Donut parts={stockParts} format={count} size={168} emptyLabel="No stock" />
              ) : (
                <span className="text-xs text-muted-foreground">{isLoading ? 'Loading…' : '—'}</span>
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-1 pt-3 border-t border-border text-[11px] text-center font-bold">
            <Link href="/inventory/low-stock" className="p-1.5 bg-warning/10 border border-warning/30 rounded-sm text-warning-emphasis">
              <div className="text-[10px] uppercase">Low Stock</div>
              <div className="text-sm font-mono font-semibold">{summary ? count(summary.lowStock) : '—'}</div>
            </Link>
            <Link href="/inventory/low-stock" className="p-1.5 bg-danger/10 border border-danger/30 rounded-sm text-danger-emphasis">
              <div className="text-[10px] uppercase">Out Stock</div>
              <div className="text-sm font-mono font-semibold">{summary ? count(summary.outOfStock) : '—'}</div>
            </Link>
            <Link href="/inventory/expiry" className="p-1.5 bg-primary/10 border border-primary/30 rounded-sm text-primary-emphasis">
              <div className="text-[10px] uppercase">Expiring</div>
              <div className="text-sm font-mono font-semibold">
                {summary ? count(summary.nearExpiry + (summary.expired ?? 0)) : '—'}
              </div>
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 bg-card p-4 rounded-sm border border-border">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[11px] uppercase text-foreground flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning-emphasis" />
              <span>Expiry Alerts</span>
              <span className="text-[10px] normal-case font-sans font-normal text-muted-foreground">(Within {EXPIRY_WINDOW_DAYS} Days)</span>
            </h2>
            {canSeeStock && (
              <Link href="/inventory/expiry" className="text-[11px] font-medium text-primary-emphasis hover:underline">
                View All Batches
              </Link>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-foreground">
              <thead className="bg-muted text-muted-foreground">
                <tr>
                  <th className="p-2">Product</th>
                  <th className="p-2">Batch</th>
                  <th className="p-2">Expiry Date</th>
                  <th className="p-2 text-right">Days Left</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-medium text-[11px]">
                {expiring.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-muted-foreground">
                      {isLoading ? 'Loading…' : canSeeStock ? 'No batches near expiry.' : '—'}
                    </td>
                  </tr>
                ) : (
                  expiring.map((batch) => (
                    <tr key={batch.id}>
                      <td className="p-2 font-bold text-foreground">{batch.medicineName}</td>
                      <td className="p-2 font-mono text-muted-foreground">{batch.batchNo}</td>
                      <td className="p-2 font-mono whitespace-nowrap">{formatDate(batch.expiryDate)}</td>
                      <td className="p-2 text-right">
                        <span
                          className={`px-2 py-0.5 font-medium font-mono rounded-sm whitespace-nowrap ${daysChip(batch.daysToExpiry)}`}
                        >
                          {batch.daysToExpiry < 0 ? 'Expired' : `${batch.daysToExpiry} Days`}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-3 bg-card p-4 rounded-sm border border-border flex flex-col justify-between">
          {/* Grows to the row's height, with the donut centred in it, so a
              short legend (or none) leaves no gap above the divider. */}
          <div className="flex-1 flex flex-col">
            <h2 className="text-[11px] uppercase text-foreground mb-2 flex items-center gap-2">
              <Wallet className="w-4 h-4 text-success-emphasis" />
              <span>Mode of Payment</span>
            </h2>
            <div className="flex-1 min-h-44 py-2 flex items-center justify-center">
              {dashboard ? (
                <Donut parts={paymentShares} format={moneyWhole} size={168} emptyLabel="No payments" />
              ) : (
                <span className="text-xs text-muted-foreground">{isLoading ? 'Loading…' : '—'}</span>
              )}
            </div>
          </div>
          {paymentShares.length > 0 && (
          <div className="text-[11px] font-mono space-y-1 border-t border-border pt-2 font-semibold">
            {paymentShares.slice(0, 3).map((share) => (
              <div key={share.label} className="flex justify-between gap-2 text-muted-foreground">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: share.color }} />
                  <span className="truncate">{share.label}:</span>
                </span>
                <strong className="text-foreground whitespace-nowrap">
                  {moneyWhole(share.value)} ({Math.round(share.percent)}%)
                </strong>
              </div>
            ))}
          </div>
          )}
        </div>
      </div>

      {/* Stock on the road, only while there is some. */}
      {transfers.length > 0 && (
        <div className="bg-card p-4 rounded-sm border border-border space-y-2 text-xs">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h2 className="text-[11px] uppercase text-foreground flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-info-emphasis" />
              <span>Stock in Transit</span>
            </h2>
            <Link href={movementsHref} className="text-[11px] font-medium text-primary-emphasis hover:underline">
              {internalSupply ? 'View Internal Supply' : 'View All Transfers'}
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {transfers.slice(0, 6).map((row) => (
              <div key={row.id} className="p-2.5 bg-muted/60 rounded-sm border border-border">
                <div className="flex justify-between gap-2 font-mono font-bold text-foreground">
                  <span className="truncate">{row.code}</span>
                  <span className="text-[10px] text-warning-emphasis">{row.status}</span>
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5 truncate">
                  {row.from} → {row.to} &bull; {formatDate(row.dispatchedAt)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <MoreShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
