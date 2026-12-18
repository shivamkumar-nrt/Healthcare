'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  Boxes,
  ClipboardCheck,
  Coins,
  FileCheck,
  LayoutGrid,
  LineChart as LineChartIcon,
  Loader2,
  Receipt,
  RotateCw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { allLeaves, visibleGroups } from '@/lib/navMenu';
import { inventoryApi, posApi, profilesApi, purchaseApi, reportsApi, type MedicineSummary, type PosSalesDashboard } from '@/lib/pharmacyApi';
import { changeLabel, changePercent, dailySeries, lastDays, returnedNote } from '@/lib/dashboardMetrics';
import { count, daysAgoIso, moneyWhole, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { LineChart } from './ui/charts';

type Tab = 'kpis' | 'balances' | 'actions';

const TABS: Array<{ value: Tab; label: string }> = [
  { value: 'kpis', label: 'Financial KPIs & Overview Chart' },
  { value: 'balances', label: 'Cashflows & Receivables' },
  { value: 'actions', label: 'System Action Grid' },
];

interface Figures {
  today: PosSalesDashboard | null;
  yesterday: PosSalesDashboard | null;
  week: PosSalesDashboard | null;
  month: PosSalesDashboard | null;
  purchaseToday: number | null;
  purchaseYesterday: number | null;
  customersToday: number | null;
  summary: MedicineSummary | null;
  payable: number | null;
}

interface Balances {
  receivable: number | null;
}

const NONE: Figures = {
  today: null,
  yesterday: null,
  week: null,
  month: null,
  purchaseToday: null,
  purchaseYesterday: null,
  customersToday: null,
  summary: null,
  payable: null,
};

/** "₹ 48,750" for a figure, a dash for one the role may not read. */
const rupees = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : moneyWhole(value);

/**
 * More Shortcuts (23-11-2026 design): the day's money in one panel — sales,
 * purchases, bills, profit and customers against yesterday, the week's sales,
 * what is owed both ways, and the jobs done most often. Opened from the
 * sidebar and the dashboard; every figure is live and checked by role.
 */
export default function MoreShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { hasAccess, activePharmacyId, activeClinicBranch, stockSupplyMode } = useRBAC();
  const [tab, setTab] = useState<Tab>('kpis');
  const [figures, setFigures] = useState<Figures>(NONE);
  const [balances, setBalances] = useState<Balances | null>(null);
  const [loading, setLoading] = useState(false);

  const canSeeSales = hasAccess('CAN_VIEW_CONSOLIDATED_ANALYTICS') || hasAccess('CAN_CREATE_POS_BILL');
  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const canSeeStock = hasAccess('CAN_MANAGE_INVENTORY');
  const canSeePurchase = hasAccess('CAN_EDIT_PURCHASE_PTR') || hasAccess('CAN_VIEW_ACCOUNTING');
  const canSeeCustomers = hasAccess('CAN_VIEW_PATIENT_LOGS');

  const load = useCallback(async () => {
    setLoading(true);
    const scope = activePharmacyId ? { pharmacyId: activePharmacyId } : {};
    const today = todayIso();
    const yesterday = daysAgoIso(1);
    const sales = (dateFrom: string, dateTo: string) =>
      canSeeSales ? posApi.dashboard({ dateFrom, dateTo, ...scope }).catch(() => null) : Promise.resolve(null);
    const purchase = (day: string) =>
      canSeePurchase
        ? reportsApi
            .grnRegister({ dateFrom: day, dateTo: day })
            .then((report) => (report?.totals?.totalValue ?? null) as number | null)
            .catch(() => null)
        : Promise.resolve(null);

    const [todaySales, yesterdaySales, week, month, purchaseToday, purchaseYesterday, customers, summary, ageing] =
      await Promise.all([
        sales(today, today),
        sales(yesterday, yesterday),
        sales(daysAgoIso(6), today),
        sales(startOfMonthIso(), today),
        purchase(today),
        purchase(yesterday),
        canSeeCustomers
          ? profilesApi
              .customers({ visitedWithinDays: 1, limit: 1 })
              .then((page) => page.meta.totalItems)
              .catch(() => null)
          : Promise.resolve(null),
        canSeeStock ? inventoryApi.summary().catch(() => null) : Promise.resolve(null),
        canSeePurchase ? purchaseApi.payablesAgeing().catch(() => null) : Promise.resolve(null),
      ]);

    setFigures({
      today: todaySales,
      yesterday: yesterdaySales,
      week,
      month,
      purchaseToday,
      purchaseYesterday,
      customersToday: customers,
      summary,
      payable: ageing && typeof ageing.outstanding === 'number' ? ageing.outstanding : null,
    });
    setLoading(false);
  }, [activePharmacyId, canSeeSales, canSeePurchase, canSeeCustomers, canSeeStock]);

  // What patients owe is read across every bill, so only when that tab is opened.
  const loadBalances = useCallback(async () => {
    if (!canSeeSales) {
      setBalances({ receivable: null });
      return;
    }
    const scope = activePharmacyId ? { pharmacyId: activePharmacyId } : {};
    const all = await posApi.dashboard({ dateFrom: '2000-01-01', dateTo: todayIso(), ...scope }).catch(() => null);
    setBalances({ receivable: all?.kpis.dueAmount ?? null });
  }, [activePharmacyId, canSeeSales]);

  // Nothing is read while the panel is shut.
  const loadWhenOpen = useCallback(async () => {
    if (open) await load();
  }, [open, load]);
  useLoadEffect(loadWhenOpen, [loadWhenOpen]);

  const wantBalances = open && tab === 'balances' && balances === null;
  const loadBalancesWhenShown = useCallback(async () => {
    if (wantBalances) await loadBalances();
  }, [wantBalances, loadBalances]);
  useLoadEffect(loadBalancesWhenShown, [loadBalancesWhenShown]);

  // A new branch or pharmacy means new figures.
  const [scopeSeen, setScopeSeen] = useState(activePharmacyId);
  if (scopeSeen !== activePharmacyId) {
    setScopeSeen(activePharmacyId);
    setBalances(null);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const visibleHrefs = useMemo(
    () => new Set(allLeaves(visibleGroups(hasAccess, undefined, stockSupplyMode)).map((leaf) => leaf.href)),
    [hasAccess, stockSupplyMode],
  );

  if (!open || typeof document === 'undefined') return null;

  const t = figures.today?.kpis;
  const y = figures.yesterday?.kpis;
  const days = lastDays(7);
  const series = dailySeries(figures.week?.trend ?? [], days).map((point, index) => ({
    label:
      new Date(`${point.date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) +
      (index === days.length - 1 ? ' (Today)' : ''),
    value: point.value,
  }));

  const actions = [
    { href: '/pos', label: 'Sales POS Billing', sub: 'F1 Billing Counter', icon: ShoppingCart, tone: 'text-emerald-600' },
    { href: '/purchase', menu: '/purchase/grn', label: 'Supplier Purchase', sub: 'GRN Inward Entry', icon: ShoppingBag, tone: 'text-blue-600' },
    {
      href: visibleHrefs.has('/supply') ? '/supply' : '/transfers',
      label: 'Stock Transfer',
      sub: 'Branch Transfer',
      icon: ArrowLeftRight,
      tone: 'text-cyan-600',
    },
    { href: '/gst-filing', label: 'GST Compliance', sub: 'GSTR-1 & GSTR-3B', icon: Receipt, tone: 'text-teal-600' },
    { href: '/sales/payments', label: 'Day Close', sub: 'Cash closures', icon: FileCheck, tone: 'text-amber-600' },
    { href: '/inventory/ledger', label: 'Stock Ledger', sub: 'Every movement', icon: Boxes, tone: 'text-purple-600' },
  ].filter((action) => visibleHrefs.has(action.menu ?? action.href));

  return createPortal(
    <div
      className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-[60] flex items-center justify-center p-3 sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="More Shortcuts"
        className="bg-background rounded-2xl shadow-2xl border border-border w-full max-w-5xl max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-3rem)] flex flex-col overflow-hidden"
      >
        <div className="pharmacy-topbar bg-card border-b border-border p-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shadow-md shrink-0">
              <LayoutGrid className="w-5 h-5" />
            </div>
            <h2 className="text-base font-extrabold text-foreground leading-tight truncate">
              More Shortcuts &amp; Financial Metrics Center
            </h2>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <div role="tablist" className="hidden sm:flex bg-muted p-1 rounded-lg text-xs font-semibold">
              {TABS.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  role="tab"
                  aria-selected={tab === entry.value}
                  onClick={() => setTab(entry.value)}
                  className={`px-3 py-1.5 rounded-md text-xs transition-all ${
                    tab === entry.value
                      ? 'bg-primary text-primary-foreground font-bold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {entry.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-lg bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Narrow screens: the tabs drop below the header. */}
        <div className="sm:hidden flex gap-1 p-2 border-b border-border bg-card text-xs font-semibold overflow-x-auto">
          {TABS.map((entry) => (
            <button
              key={entry.value}
              type="button"
              onClick={() => setTab(entry.value)}
              className={`px-3 py-1.5 rounded-md text-xs whitespace-nowrap ${
                tab === entry.value ? 'bg-primary text-primary-foreground font-bold' : 'text-muted-foreground'
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {tab === 'kpis' && (
            <>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <KpiCard
                  label="Today Sales"
                  icon={TrendingUp}
                  tone="emerald"
                  value={t ? rupees(t.netSales) : '—'}
                  change={t && y ? changePercent(t.netSales, y.netSales) : null}
                  before={y ? rupees(y.netSales) : null}
                  note={t ? returnedNote(t, moneyWhole) : null}
                />
                <KpiCard
                  label="Today Purchase"
                  icon={ShoppingBag}
                  tone="blue"
                  value={rupees(figures.purchaseToday)}
                  change={
                    figures.purchaseToday !== null && figures.purchaseYesterday !== null
                      ? changePercent(figures.purchaseToday, figures.purchaseYesterday)
                      : null
                  }
                  before={figures.purchaseYesterday !== null ? rupees(figures.purchaseYesterday) : null}
                />
                <KpiCard
                  label="Total Orders"
                  icon={ClipboardCheck}
                  tone="purple"
                  value={t ? count(t.billCount) : '—'}
                  change={t && y ? changePercent(t.billCount, y.billCount) : null}
                  before={y ? count(y.billCount) : null}
                />
                <KpiCard
                  label="Gross Profit"
                  icon={Coins}
                  tone="amber"
                  value={canSeeCosts && t?.profitAmount !== undefined ? rupees(t.profitAmount) : '—'}
                  change={
                    canSeeCosts && t?.profitAmount !== undefined && y?.profitAmount !== undefined
                      ? changePercent(t.profitAmount, y.profitAmount)
                      : null
                  }
                  before={canSeeCosts && y?.profitAmount !== undefined ? rupees(y.profitAmount) : null}
                />
                <KpiCard
                  label="Total Customers"
                  icon={Users}
                  tone="teal"
                  value={figures.customersToday !== null ? count(figures.customersToday) : '—'}
                  change={null}
                  before={null}
                />
              </div>

              <div className="bg-card p-4 rounded-xl border border-border space-y-3">
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <h3 className="text-xs font-extrabold text-foreground flex items-center gap-2">
                    <LineChartIcon className="w-4 h-4 text-emerald-600" />
                    <span>Sales Overview &amp; Daily Trend</span>
                  </h3>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted-foreground font-mono">Last 7 Days</span>
                    <button
                      type="button"
                      onClick={() => void load()}
                      disabled={loading}
                      className="px-2 py-1 bg-muted hover:brightness-95 rounded text-[11px] font-bold text-foreground flex items-center gap-1 disabled:opacity-60"
                    >
                      {loading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCw className="w-3 h-3" />}
                      Refresh Chart
                    </button>
                  </div>
                </div>
                <div className="h-64 w-full">
                  {canSeeSales ? (
                    <LineChart
                      points={series}
                      color="#059669"
                      format={(value) => moneyWhole(value)}
                      axisFormat={(value) => moneyWhole(value)}
                    />
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-muted-foreground">—</div>
                  )}
                </div>
              </div>
            </>
          )}

          {tab === 'balances' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              <BalanceCard
                label="Today's Collection"
                value={t ? rupees(t.collectedAmount) : '—'}
                sub="Cash + UPI + Cards"
                icon={Wallet}
                tone="emerald"
              />
              <BalanceCard
                label="Today's Purchase"
                value={rupees(figures.purchaseToday)}
                sub="Supplier GRN Inward"
                icon={Truck}
                tone="blue"
              />
              <BalanceCard
                label="Current Stock Value"
                value={canSeeCosts && figures.summary?.inventoryValue !== undefined ? rupees(figures.summary.inventoryValue) : '—'}
                sub={figures.summary ? `${count(figures.summary.inStock + figures.summary.lowStock + figures.summary.nearExpiry)} SKUs in hand` : ''}
                icon={Boxes}
                tone="purple"
              />
              <BalanceCard
                label="Credit Receivables"
                value={balances === null ? '…' : rupees(balances.receivable)}
                sub="Patient dues"
                icon={ArrowDownLeft}
                tone="amber"
              />
              <BalanceCard
                label="Credit Payable"
                value={rupees(figures.payable)}
                sub="Vendor outstanding"
                icon={ArrowUpRight}
                tone="rose"
              />
              <BalanceCard
                label="Gross Profit (Month)"
                value={canSeeCosts && figures.month?.kpis.profitAmount !== undefined ? rupees(figures.month.kpis.profitAmount) : '—'}
                sub={
                  canSeeCosts && figures.month && figures.month.kpis.netSales > 0 && figures.month.kpis.profitAmount !== undefined
                    ? `${((figures.month.kpis.profitAmount / figures.month.kpis.netSales) * 100).toFixed(1)}% margin`
                    : ''
                }
                icon={Award}
                tone="emerald"
              />
            </div>
          )}

          {tab === 'actions' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-bold">
              {actions.map((action) => (
                <Link
                  key={action.label}
                  href={action.href}
                  onClick={onClose}
                  className="p-3 bg-card hover:bg-muted border border-border rounded-xl flex items-center gap-3 transition-all text-left"
                >
                  <action.icon className={`w-5 h-5 shrink-0 ${action.tone}`} />
                  <div className="min-w-0">
                    <div className="text-foreground truncate">{action.label}</div>
                    <div className="text-[10px] font-normal text-muted-foreground truncate">{action.sub}</div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="bg-card px-4 py-3 border-t border-border flex items-center justify-between gap-3 shrink-0 text-xs font-semibold text-muted-foreground">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate">
              Branch: <strong className="text-foreground">{activeClinicBranch?.name ?? '—'}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-primary text-primary-foreground hover:bg-primary-hover rounded-lg text-xs font-bold transition-all shrink-0"
          >
            Close Shortcuts (Esc)
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type Tone = 'emerald' | 'blue' | 'purple' | 'amber' | 'teal' | 'rose';

const TONE_CHIP: Record<Tone, string> = {
  emerald: 'bg-emerald-100 text-emerald-700',
  blue: 'bg-blue-100 text-blue-700',
  purple: 'bg-purple-100 text-purple-700',
  amber: 'bg-amber-100 text-amber-700',
  teal: 'bg-teal-100 text-teal-700',
  rose: 'bg-rose-100 text-rose-700',
};

const TONE_TEXT: Record<Tone, string> = {
  emerald: 'text-emerald-600',
  blue: 'text-blue-600',
  purple: 'text-purple-600',
  amber: 'text-amber-600',
  teal: 'text-teal-600',
  rose: 'text-rose-600',
};

function KpiCard({
  label,
  icon: Icon,
  tone,
  value,
  change,
  before,
  note = null,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: Tone;
  value: string;
  change: number | null;
  before: string | null;
  /** A small line under the figure, e.g. what was returned out of it. */
  note?: string | null;
}) {
  const text = changeLabel(change);
  return (
    <div className="bg-card p-3.5 rounded-xl border border-border">
      <div className="flex items-center justify-between text-[11px] font-bold text-muted-foreground">
        <span>{label}</span>
        <span className={`p-1 rounded ${TONE_CHIP[tone]}`}>
          <Icon className="w-3.5 h-3.5" />
        </span>
      </div>
      <div className="mt-2">
        <div className="text-lg font-black font-mono text-foreground tabular-nums">{value}</div>
        {before !== null && (
          <div
            className={`text-[10px] font-bold mt-0.5 ${
              change !== null && change < 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          >
            {text} <span className="font-normal text-muted-foreground">vs Yest. {before}</span>
          </div>
        )}
        {note && <div className="text-[10px] text-muted-foreground mt-0.5">{note}</div>}
      </div>
    </div>
  );
}

function BalanceCard({
  label,
  value,
  sub,
  icon: Icon,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  tone: Tone;
}) {
  return (
    <div className="bg-card p-4 rounded-xl border border-border flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-bold text-muted-foreground uppercase">{label}</div>
        <div className={`text-xl font-black font-mono mt-1 tabular-nums ${TONE_TEXT[tone]}`}>{value}</div>
        {sub && <div className="text-[10px] text-muted-foreground mt-0.5">{sub}</div>}
      </div>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${TONE_CHIP[tone]}`}>
        <Icon className="w-5 h-5" />
      </div>
    </div>
  );
}
