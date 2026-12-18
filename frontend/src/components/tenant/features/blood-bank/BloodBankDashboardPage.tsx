"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Droplet, HeartPulse, Activity, AlertTriangle } from "lucide-react";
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
        <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,var(--brand-primary),var(--brand-primary-hover))] p-6 text-white shadow-lg">
          <Droplet aria-hidden className="absolute -right-6 -top-6 h-44 w-44 rotate-12 fill-white/10 text-white/10" />
          <Droplet aria-hidden className="absolute bottom-[-30px] right-32 h-28 w-28 -rotate-12 fill-white/10 text-white/10" />
          <div className="relative flex flex-wrap items-center justify-between gap-6">
            <div className="max-w-md">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[0.6875rem] uppercase tracking-wide backdrop-blur">
                <HeartPulse className="h-3.5 w-3.5" /> Blood Bank
              </div>
              <h2 className="text-2xl" style={{ fontWeight: 700 }}>Every unit counts</h2>
              <p className="mt-1 text-sm text-white/80">
                Live stock, donors, requests and expiry in one place.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { icon: Droplet, label: "Available units", value: summary.data?.components.available },
                { icon: AlertTriangle, label: "Pending requests", value: summary.data?.pendingRequests },
                { icon: Activity, label: "Collections today", value: summary.data?.today.collections },
              ].map(({ icon: Icon, label, value }) => (
                <div key={label} className="min-w-[110px] rounded-xl bg-white/15 px-4 py-3 backdrop-blur">
                  <Icon className="mb-1 h-4 w-4 text-white/80" />
                  <div className="text-2xl leading-none" style={{ fontWeight: 700 }}>{value ?? "—"}</div>
                  <div className="mt-1 text-[0.6875rem] text-white/75">{label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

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
