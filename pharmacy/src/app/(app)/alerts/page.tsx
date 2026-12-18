'use client';

import React, { Suspense, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  BellRing,
  Bot,
  CalendarClock,
  LayoutGrid,
  Loader2,
  PackageX,
  RefreshCcw,
  RotateCw,
  ShoppingCart,
  Wallet,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import {
  ALERT_GATES,
  ALERT_LABELS,
  ALERT_TYPES,
  DEFAULT_TRANSFER_STALE_DAYS,
  badgeText,
  digestTotal,
  parseAlertType,
  type AlertType,
} from '@/lib/analyticsAlerts';
import { anyGateAllows, grantSlugsOf } from '@/lib/analyticsGates';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { buttonClass } from '@/components/ui/form';
import { useAlertData } from '@/components/alerts/useAlertData';
import {
  BusinessDigest,
  ExpiryAlerts,
  LowStockAlerts,
  OutstandingAlerts,
  RefillAlerts,
  ReorderAlerts,
  TransferAlerts,
} from '@/components/alerts/AlertLists';
import {
  AUTOMATION_EDIT_SLUG,
  AUTOMATION_RUN_SLUGS,
  AutomationPanel,
} from '@/components/alerts/AutomationPanel';
import { AUTOMATION_TAB } from '@/lib/alertAutomation';

const ALERT_ICONS: Record<AlertType, React.ComponentType<{ className?: string }>> = {
  business: LayoutGrid,
  'low-stock': PackageX,
  expiry: CalendarClock,
  reorder: ShoppingCart,
  refill: RefreshCcw,
  outstanding: Wallet,
  transfer: ArrowLeftRight,
};

/**
 * Alerts - what needs somebody's attention, by kind.
 *
 * The menu links here as `/alerts?type=<key>`. Every tab carries a count, and
 * the count is the length of the list the tab opens - both come from one set
 * of reads made once for the page. A type the role may not read is hidden;
 * the digest shows whichever of them it can.
 */
function AlertsScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, hasAccess, hasSlug, activePharmacyId } = useRBAC();

  const [refreshKey, setRefreshKey] = useState(0);
  const [staleDays, setStaleDays] = useState(DEFAULT_TRANSFER_STALE_DAYS);

  const canSeeCosts = hasAccess('CAN_VIEW_COSTS');
  const access = { hasAccess, hasSlug };
  const data = useAlertData({ refreshKey, staleDays, pharmacyId: activePharmacyId });

  const allowedTypes = ALERT_TYPES.filter(
    (type) => type === 'business' || anyGateAllows(ALERT_GATES[type], access),
  );
  const requested = parseAlertType(searchParams.get('type'));
  const type: AlertType = allowedTypes.includes(requested) ? requested : 'business';

  // The Automation tab sits beside the alert types rather than among them: it
  // has no count, and its reads are the counter settings and the job runs.
  const canEditAutomation = hasSlug(AUTOMATION_EDIT_SLUG);
  const canReadAutomationRuns = AUTOMATION_RUN_SLUGS.some((slug) => hasSlug(slug));
  const automationAllowed = canEditAutomation || canReadAutomationRuns;
  const showAutomation =
    automationAllowed && searchParams.get('type')?.trim().toLowerCase() === AUTOMATION_TAB;

  const anyAllowed =
    allowedTypes.length > 1 || data.gates.coldChain || data.gates.cashClosure || automationAllowed;

  const badge = (key: AlertType) => (key === 'business' ? digestTotal(data.counts) : data.counts[key]);

  const go = (next: AlertType | typeof AUTOMATION_TAB) => {
    router.replace(`${pathname}?type=${next}`, { scroll: false });
  };

  if (!anyAllowed) {
    return (
      <PermissionNote>
        {permissionHelp(
          'see pharmacy alerts',
          currentUser?.role,
          grantSlugsOf([
            ...Object.values(ALERT_GATES).flat(),
            'coldChain',
            'cashClosure',
          ]),
        )}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5 relative">
      <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="p-2 bg-primary rounded-xl text-primary-foreground shadow-lg">
              <BellRing className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-foreground">Alerts</h1>
              <p className="text-xs text-muted-foreground">
                What needs attention, and where it is dealt with.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRefreshKey((key) => key + 1)}
            disabled={data.isLoading}
            className={buttonClass.secondary}
          >
            {data.isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
            Refresh
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Alert types"
          className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border overflow-x-auto"
        >
          {allowedTypes.map((key) => {
            const TabIcon = ALERT_ICONS[key];
            const active = key === type && !showAutomation;
            const value = badge(key);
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
                <TabIcon className="w-4 h-4" /> {ALERT_LABELS[key]}
                <span
                  aria-label={value === null ? 'not loaded' : `${value} to act on`}
                  className={`min-w-5 px-1.5 py-0.5 rounded-full text-[10px] font-black tabular-nums text-center ${
                    value
                      ? 'bg-danger text-danger-foreground'
                      : active
                        ? 'bg-primary-foreground/20'
                        : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {badgeText(value)}
                </span>
              </button>
            );
          })}
          {automationAllowed && (
            <button
              type="button"
              role="tab"
              aria-selected={showAutomation}
              onClick={() => go(AUTOMATION_TAB)}
              className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${
                showAutomation
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Bot className="w-4 h-4" /> Automation
            </button>
          )}
        </div>
      </div>

      {showAutomation ? (
        <AutomationPanel
          canReadSettings={canEditAutomation}
          canReadRuns={canReadAutomationRuns}
          canEdit={canEditAutomation}
          refreshKey={refreshKey}
          roleName={currentUser?.role}
        />
      ) : (
        <>
          {type === 'business' && <BusinessDigest data={data} canSeeCosts={canSeeCosts} staleDays={staleDays} />}
          {type === 'low-stock' && <LowStockAlerts data={data} />}
          {type === 'expiry' && <ExpiryAlerts data={data} canSeeCosts={canSeeCosts} />}
          {type === 'reorder' && <ReorderAlerts data={data} canSeeCosts={canSeeCosts} />}
          {type === 'refill' && <RefillAlerts data={data} />}
          {type === 'outstanding' && <OutstandingAlerts data={data} />}
          {type === 'transfer' && (
            <TransferAlerts data={data} staleDays={staleDays} onStaleDaysChange={setStaleDays} />
          )}
        </>
      )}
    </div>
  );
}

export default function AlertsPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading alerts…</div>}>
      <AlertsScreen />
    </Suspense>
  );
}
