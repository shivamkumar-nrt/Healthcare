'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Activity,
  BarChart3,
  Boxes,
  CreditCard,
  LineChart,
  ShieldCheck,
  ShoppingCart,
  Stethoscope,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { anyGateAllows, grantSlugsOf } from '@/lib/analyticsGates';
import {
  ANALYTICS_REPORTS,
  ANALYTICS_REPORT_LABELS,
  REPORT_GATES,
  parseAnalyticsReport,
  resolveReport,
  type AnalyticsReport,
} from '@/lib/analyticsReports';
import { SALES_GROUPINGS, type SalesGrouping } from '@/lib/api/analyticsApi';
import { permissionHelp } from '@/lib/permissionHelp';
import { daysAgoIso, todayIso } from '@/lib/format';
import { PermissionNote } from '@/components/PermissionNote';
import { SelectBox, compactInputClass } from '@/components/ui/form';
import type { AnalyticsFilters } from '@/components/analytics/filters';
import {
  CustomerReport,
  DoctorReport,
  PaymentReport,
  SalesReport,
} from '@/components/analytics/SalesReports';
import {
  InventoryReport,
  ProfitReport,
  PurchaseReport,
  SupplierReport,
} from '@/components/analytics/StockReports';
import { ComplianceReport, OpsDashboard } from '@/components/analytics/OpsReports';

const REPORT_ICONS: Record<AnalyticsReport, React.ComponentType<{ className?: string }>> = {
  dashboard: Activity,
  sales: BarChart3,
  purchase: ShoppingCart,
  inventory: Boxes,
  profit: TrendingUp,
  customer: Users,
  supplier: Truck,
  doctor: Stethoscope,
  payment: CreditCard,
  compliance: ShieldCheck,
};

/**
 * Reports & analytics - one page, one report at a time.
 *
 * The menu links here as `/analytics?report=<key>`; the tab strip writes the
 * same parameter, so a report can be bookmarked or sent to somebody. Each tab
 * is shown only to a role that may use at least one of the reads it is made
 * of, and each panel inside checks its own read - the reports here sit under
 * a dozen different grants, and one refused panel should cost that panel,
 * not the page.
 */
function AnalyticsScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, hasAccess, hasSlug, clinicBranches, activeClinicBranch } = useRBAC();

  const requested = parseAnalyticsReport(searchParams.get('report'));
  const groupParam = searchParams.get('groupBy');
  const groupBy: SalesGrouping = (SALES_GROUPINGS as readonly string[]).includes(groupParam ?? '')
    ? (groupParam as SalesGrouping)
    : 'item';

  const [dateFrom, setDateFrom] = useState(daysAgoIso(30));
  const [dateTo, setDateTo] = useState(todayIso());
  const [branchId, setBranchId] = useState('');

  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const access = useMemo(() => ({ hasAccess, hasSlug }), [hasAccess, hasSlug]);
  const allowedReports = ANALYTICS_REPORTS.filter((report) => anyGateAllows(REPORT_GATES[report], access));
  const report = resolveReport(requested, (key) => allowedReports.includes(key));

  // A from-date after the to-date is a 400 on every route; read it as the
  // same day rather than show ten empty panels.
  const from = dateFrom && dateTo && dateFrom > dateTo ? dateTo : dateFrom || dateTo;
  const filters: AnalyticsFilters = {
    dateFrom: from,
    dateTo,
    ...(branchId ? { branchId } : {}),
    key: `${from}|${dateTo}|${branchId}`,
  };

  const go = (next: AnalyticsReport, extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ report: next, ...extra });
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };

  if (!report) {
    return (
      <PermissionNote>
        {permissionHelp(
          'open any pharmacy report',
          currentUser?.role,
          grantSlugsOf(ANALYTICS_REPORTS.flatMap((key) => [...REPORT_GATES[key]])),
        )}
      </PermissionNote>
    );
  }

  const Icon = REPORT_ICONS[report];

  return (
    <div className="space-y-5 relative">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex items-center gap-2">
          <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
            <LineChart className="w-5 h-5" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-foreground">Reports &amp; analytics</h1>
            <p className="text-xs text-muted-foreground">
              Sales, stock, money and compliance, each from the report the books are built on.
            </p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Reports"
          className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border overflow-x-auto"
        >
          {allowedReports.map((key) => {
            const TabIcon = REPORT_ICONS[key];
            const active = key === report;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => go(key)}
                className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                  active
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <TabIcon className="w-4 h-4" /> {ANALYTICS_REPORT_LABELS[key]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="glass-panel p-3 rounded-2xl border border-border bg-card flex flex-wrap items-center gap-2 text-xs">
        <Icon className="w-4 h-4 text-primary-emphasis" />
        <span className="font-bold text-foreground mr-1">{ANALYTICS_REPORT_LABELS[report]}</span>
        <div className="w-36">
          <input
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(event) => setDateFrom(event.target.value)}
            aria-label="From date"
            className={`${compactInputClass} tabular-nums`}
          />
        </div>
        <span className="text-muted-foreground">to</span>
        <div className="w-36">
          <input
            type="date"
            value={dateTo}
            max={todayIso()}
            onChange={(event) => setDateTo(event.target.value || todayIso())}
            aria-label="To date"
            className={`${compactInputClass} tabular-nums`}
          />
        </div>
        {clinicBranches.length > 1 && (
          <div className="w-52">
            <SelectBox compact value={branchId} onChange={setBranchId} aria-label="Branch">
              <option value="">{activeClinicBranch ? `${activeClinicBranch.name} (current)` : 'Current branch'}</option>
              {clinicBranches
                .filter((branch) => branch.id !== activeClinicBranch?.id)
                .map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
            </SelectBox>
          </div>
        )}
        <span className="ml-auto text-[11px] text-muted-foreground">
          Branch applies to sales, customer dues, day-end and KPIs; the rest are clinic-wide.
        </span>
      </div>

      {report === 'dashboard' && <OpsDashboard filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'sales' && (
        <SalesReport
          filters={filters}
          canSeeCosts={canSeeCosts}
          groupBy={groupBy}
          onGroupByChange={(next) => go('sales', { groupBy: next })}
        />
      )}
      {report === 'purchase' && <PurchaseReport filters={filters} />}
      {report === 'inventory' && <InventoryReport filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'profit' && <ProfitReport filters={filters} />}
      {report === 'customer' && <CustomerReport filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'supplier' && <SupplierReport filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'doctor' && <DoctorReport filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'payment' && <PaymentReport filters={filters} canSeeCosts={canSeeCosts} />}
      {report === 'compliance' && <ComplianceReport filters={filters} canSeeCosts={canSeeCosts} />}
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading reports…</div>}>
      <AnalyticsScreen />
    </Suspense>
  );
}
