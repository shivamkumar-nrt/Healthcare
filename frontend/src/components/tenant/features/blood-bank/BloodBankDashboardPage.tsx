"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { bloodBankBanksService } from "@/services/blood-bank-banks.service";
import { bloodBankDashboardService } from "@/services/blood-bank-dashboard.service";
import {
  DashboardCard,
  useDashboardSection,
  type DashboardSectionState,
} from "./BloodBankDashboardSection";
import {
  ActivityPanel,
  AlertsPanel,
  BloodGroupGrid,
  DonorsPanel,
  ExpiryDisposalPanel,
} from "./BloodBankDashboardPanels";
import { BloodBankStatGrid, useBloodBankCan } from "./blood-bank-ui";
import { buildListQuery } from "./blood-bank.helpers";
import { buildSummaryStats } from "./dashboard.helpers";

const ALL_BANKS = "__all__";

function toState<T>(section: {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
}): DashboardSectionState {
  return {
    loading: section.loading,
    error: section.error,
    hasData: section.data !== null,
    reload: section.reload,
  };
}

export function BloodBankDashboardPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const canReadBanks = can("tenant:blood_bank.facility:read");

  const [bankId, setBankId] = useState<string>(ALL_BANKS);
  const [banks, setBanks] = useState<Array<{ id: string; name: string }>>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const scope = bankId === ALL_BANKS ? undefined : bankId;

  useEffect(() => {
    if (!canReadBanks) return;
    let cancelled = false;
    bloodBankBanksService
      .list(buildListQuery({ limit: 100, sortBy: "name:ASC", filters: { status: "ACTIVE" } }))
      .then((page) => {
        if (!cancelled) setBanks(page.data.map((b) => ({ id: b.id, name: b.name })));
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Failed to load blood banks");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canReadBanks]);

  const summary = useDashboardSection(bloodBankDashboardService.summary, scope, refreshKey);
  const groups = useDashboardSection(bloodBankDashboardService.bloodGroups, scope, refreshKey);
  const alerts = useDashboardSection(bloodBankDashboardService.alerts, scope, refreshKey);
  const donors = useDashboardSection(bloodBankDashboardService.donors, scope, refreshKey);
  const expiry = useDashboardSection(bloodBankDashboardService.expiryDisposal, scope, refreshKey);
  const activity = useDashboardSection(bloodBankDashboardService.activity, scope, refreshKey);

  const reloading =
    summary.loading ||
    groups.loading ||
    alerts.loading ||
    donors.loading ||
    expiry.loading ||
    activity.loading;

  const stats = useMemo(
    () => (summary.data ? buildSummaryStats(summary.data) : []),
    [summary.data],
  );
  const nearExpiryUnset = summary.data ? !summary.data.nearExpiryConfigured : false;

  return (
    <>
      <PageHeader
        title="Blood Bank Dashboard"
        breadcrumbs={[{ label: "Blood Bank" }, { label: "Dashboard" }]}
        layout="breadcrumb-left"
        showBack={false}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => setRefreshKey((key) => key + 1)}
        isReloading={reloading}
        reloadTooltip="Refresh dashboard"
        actions={
          canReadBanks && banks.length > 0 ? (
            <Select value={bankId} onValueChange={setBankId}>
              <SelectTrigger className="h-9 w-[200px] text-sm" aria-label="Blood bank">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_BANKS}>All blood banks</SelectItem>
                {banks.map((bank) => (
                  <SelectItem key={bank.id} value={bank.id}>
                    {bank.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : undefined
        }
      />

      <div className="space-y-4 px-4 pb-6 pt-4">
        <DashboardCard title="Stock summary" state={toState(summary)} skeletonHeight="h-52">
          <BloodBankStatGrid
            columns="lg:grid-cols-5"
            items={stats.map((stat) => ({
              label: stat.label,
              color: stat.color,
              hint: stat.hint,
              value:
                stat.value === null ? (
                  <span className="text-sm text-gray-500 dark:text-zinc-400">
                    Not configured
                  </span>
                ) : (
                  stat.value
                ),
            }))}
          />
          {nearExpiryUnset ? (
            <p className="mt-3 text-xs text-gray-500 dark:text-zinc-400">
              Near-expiry stock is not tracked yet.{" "}
              <Link
                href="/blood-bank/settings"
                onClick={(event) => {
                  event.preventDefault();
                  navigateTo("/blood-bank/settings");
                }}
                className="text-primary underline underline-offset-2"
              >
                Set the near-expiry window in Settings
              </Link>
              .
            </p>
          ) : null}
        </DashboardCard>

        <div className="grid gap-4 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <DashboardCard
              title="Availability by blood group"
              state={toState(groups)}
              skeletonHeight="h-56"
            >
              {groups.data ? <BloodGroupGrid data={groups.data} /> : null}
            </DashboardCard>
          </div>
          <DashboardCard title="Alerts" state={toState(alerts)} skeletonHeight="h-56">
            {alerts.data ? <AlertsPanel data={alerts.data} navigate={navigateTo} /> : null}
          </DashboardCard>
        </div>

        <DashboardCard
          title="Donors"
          description="Eligibility and donation activity"
          state={toState(donors)}
          skeletonHeight="h-72"
        >
          {donors.data ? <DonorsPanel data={donors.data} /> : null}
        </DashboardCard>

        <DashboardCard
          title="Expiry & disposal"
          description="Expiry, disposal and wastage over time"
          state={toState(expiry)}
          skeletonHeight="h-72"
        >
          {expiry.data ? <ExpiryDisposalPanel data={expiry.data} /> : null}
        </DashboardCard>

        <DashboardCard title="Recent activity" state={toState(activity)} skeletonHeight="h-48">
          {activity.data ? <ActivityPanel data={activity.data} /> : null}
        </DashboardCard>
      </div>
    </>
  );
}
