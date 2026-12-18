"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import type {
  BloodBankDashboardActivity,
  BloodBankDashboardAlerts,
  BloodBankDashboardBloodGroups,
  BloodBankDashboardDonors,
  BloodBankDashboardExpiryDisposal,
} from "@/services/blood-bank-dashboard.service";
import { MonthlyTrendChart, LabelCountChart } from "./BloodBankDashboardCharts";
import {
  BloodBankEmptyState,
  BloodBankStatGrid,
  BloodBankStatusBadge,
  BloodGroupBadge,
} from "./blood-bank-ui";
import { describeTimeLeft, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import {
  describeGroupStock,
  formatNullableCount,
  formatPercent,
} from "./dashboard.helpers";

type Navigate = (path: string) => void;

function LinkRow({
  label,
  value,
  onClick,
  tone,
  note,
}: {
  label: string;
  value: ReactNode;
  onClick?: () => void;
  tone?: "danger" | "warning" | "neutral";
  note?: string;
}) {
  const color =
    tone === "danger"
      ? "text-red-600 dark:text-red-400"
      : tone === "warning"
        ? "text-amber-600 dark:text-amber-400"
        : "text-gray-900 dark:text-white";
  const body = (
    <>
      <span className="text-sm text-gray-700 dark:text-zinc-300">{label}</span>
      <span className="flex items-center gap-2">
        <span className={`text-sm ${color}`} style={{ fontWeight: 700 }}>
          {value}
        </span>
        {onClick ? <ChevronRight className="h-3.5 w-3.5 text-gray-400" /> : null}
      </span>
    </>
  );
  const className =
    "flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left";
  return (
    <div>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className={`${className} hover:bg-gray-50 dark:hover:bg-zinc-900/60`}
        >
          {body}
        </button>
      ) : (
        <div className={className}>{body}</div>
      )}
      {note ? (
        <p className="px-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">{note}</p>
      ) : null}
    </div>
  );
}

export function BloodGroupGrid({ data }: { data: BloodBankDashboardBloodGroups }) {
  return (
    <div className="space-y-3">
      {!data.criticalThresholdConfigured ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Critical stock threshold not configured, so no group is flagged.
        </p>
      ) : (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Critical below {data.criticalStockThreshold} available units.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {data.groups.map((row) => {
          const maxAvail = Math.max(1, ...data.groups.map((g) => g.available));
          const { critical, note } = describeGroupStock(
            row,
            data.criticalThresholdConfigured,
          );
          return (
            <div
              key={row.bloodGroup}
              className={`relative overflow-hidden rounded-xl border p-3 transition duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                critical
                  ? "border-red-300 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/20"
                  : "border-gray-200 bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--brand-primary)_7%,white),white)] dark:border-zinc-800 dark:bg-black"
              }`}
            >
              <div className="mb-2 flex items-center justify-between">
                <BloodGroupBadge group={row.bloodGroup} />
                {critical ? (
                  <span
                    className="rounded bg-red-100 px-1.5 py-0.5 text-[0.625rem] text-red-700 dark:bg-red-950/60 dark:text-red-300"
                    style={{ fontWeight: 700 }}
                  >
                    Critical
                  </span>
                ) : null}
              </div>
              <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                {row.available}
              </div>
              <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">available</div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${critical ? "bg-red-500" : "bg-[var(--brand-primary)]"}`}
                  style={{ width: `${Math.round((row.available / maxAvail) * 100)}%` }}
                />
              </div>
              <dl className="mt-2 space-y-0.5 text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                <div className="flex justify-between">
                  <dt>Reserved</dt>
                  <dd>{row.reserved}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Near expiry</dt>
                  <dd>{row.nearExpiry === null ? "n/a" : row.nearExpiry}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Pending requests</dt>
                  <dd>{row.pendingRequests}</dd>
                </div>
              </dl>
              {note ? (
                <p className="mt-1.5 text-[0.625rem] text-gray-400 dark:text-zinc-500">{note}</p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AlertsPanel({
  data,
  navigate,
}: {
  data: BloodBankDashboardAlerts;
  navigate: Navigate;
}) {
  const critical = data.criticalStock.groups.filter((group) => group.critical);
  const nothing =
    critical.length === 0 &&
    data.expired === 0 &&
    data.disposalPending === 0 &&
    data.pendingRequests === 0 &&
    (data.nearExpiry.total ?? 0) === 0;

  return (
    <div className="space-y-1">
      {nothing && data.criticalStock.configured && data.nearExpiry.configured ? (
        <p className="px-2 text-xs text-emerald-600 dark:text-emerald-400">
          No alerts right now.
        </p>
      ) : null}

      {data.criticalStock.configured ? (
        <LinkRow
          label="Critical stock"
          value={
            critical.length === 0
              ? "None"
              : critical.map((group) => group.bloodGroup).join(", ")
          }
          tone={critical.length > 0 ? "danger" : "neutral"}
          onClick={() => navigate("/blood-bank/inventory")}
        />
      ) : (
        <LinkRow
          label="Critical stock"
          value="Not configured"
          note="Set a critical stock threshold in Settings to be alerted."
          onClick={() => navigate("/blood-bank/settings")}
        />
      )}

      {data.nearExpiry.configured ? (
        <div>
          <LinkRow
            label="Near expiry"
            value={formatNullableCount(data.nearExpiry.total)}
            tone={(data.nearExpiry.total ?? 0) > 0 ? "warning" : "neutral"}
            onClick={() => navigate("/blood-bank/inventory")}
          />
          {data.nearExpiry.items.length > 0 ? (
            <ul className="mb-1 ml-2 space-y-1 border-l border-gray-200 pl-3 dark:border-zinc-800">
              {data.nearExpiry.items.map((item) => (
                <li
                  key={item.componentId}
                  className="flex items-center justify-between gap-2 text-xs text-gray-600 dark:text-zinc-400"
                >
                  <span className="flex items-center gap-2">
                    <BloodGroupBadge group={item.bloodGroup} />
                    {item.componentNumber} · {item.componentCode}
                  </span>
                  <span className="text-orange-600 dark:text-orange-400">
                    {describeTimeLeft(item.expiresAt, new Date())}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <LinkRow
          label="Near expiry"
          value="Not configured"
          note="Set the near-expiry window in Settings to see expiring stock."
          onClick={() => navigate("/blood-bank/settings")}
        />
      )}

      <LinkRow
        label="Expired"
        value={data.expired}
        tone={data.expired > 0 ? "danger" : "neutral"}
        onClick={() => navigate("/blood-bank/inventory")}
      />
      <LinkRow
        label="Disposal pending"
        value={data.disposalPending}
        tone={data.disposalPending > 0 ? "warning" : "neutral"}
        onClick={() => navigate("/blood-bank/inventory")}
      />
      <LinkRow
        label="Pending requests"
        value={data.pendingRequests}
        tone={data.pendingRequests > 0 ? "warning" : "neutral"}
      />
    </div>
  );
}

export function DonorsPanel({ data }: { data: BloodBankDashboardDonors }) {
  return (
    <div className="space-y-4">
      <BloodBankStatGrid
        columns="lg:grid-cols-4"
        items={[
          { label: "Donors", value: data.total },
          { label: "Active", value: data.active, color: "#10b981" },
          { label: "New this month", value: data.newThisMonth },
          { label: "Repeat donors", value: data.repeat, hint: `Rate ${formatPercent(data.repeatDonationRate)}` },
          { label: "Eligible", value: data.eligible, color: "#10b981" },
          { label: "Eligible again today", value: data.eligibleAgainToday, color: "#3b82f6" },
          { label: "Not yet eligible", value: data.notYetEligible, color: "#f59e0b" },
          { label: "Pending eligibility", value: data.pendingEligibility, color: "#f59e0b" },
          { label: "Temporarily deferred", value: data.temporarilyDeferred, color: "#f97316" },
          { label: "Permanently deferred", value: data.permanentlyDeferred, color: "#ef4444" },
          { label: "Donations today", value: data.donationsToday },
          { label: "Donations this month", value: data.donationsThisMonth, hint: `${data.totalDonations} all time` },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Donors by blood group
          </h4>
          <LabelCountChart rows={data.bloodGroupDistribution} label="Donors" />
        </div>
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Donations, last 12 months
          </h4>
          <MonthlyTrendChart points={data.donationTrend} label="Donations" />
        </div>
      </div>
    </div>
  );
}

export function ExpiryDisposalPanel({
  data,
}: {
  data: BloodBankDashboardExpiryDisposal;
}) {
  return (
    <div className="space-y-4">
      <BloodBankStatGrid
        columns="lg:grid-cols-4"
        items={[
          {
            label: "Near expiry",
            value: formatNullableCount(data.nearExpiry),
            hint: data.nearExpiryConfigured ? undefined : "Set the window in Settings",
            color: "#f97316",
          },
          { label: "Expired today", value: data.expiredToday, color: "#ef4444" },
          { label: "Expired this week", value: data.expiredThisWeek, color: "#ef4444" },
          { label: "Disposal pending", value: data.disposalPending, color: "#f97316" },
          { label: "Awaiting approval", value: data.awaitingApproval, color: "#f59e0b" },
          { label: "Approved for disposal", value: data.approvedForDisposal, color: "#3b82f6" },
          { label: "Disposed today", value: data.disposedToday },
          { label: "Disposed this month", value: data.disposedThisMonth },
          {
            label: "Wastage this month",
            value: data.wastageThisMonth.count,
            hint: `${data.wastageThisMonth.volumeMl} mL`,
            color: "#ef4444",
          },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Expiry trend
          </h4>
          <MonthlyTrendChart points={data.expiryTrend} label="Expired" color="#ef4444" />
        </div>
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Disposal trend
          </h4>
          <MonthlyTrendChart points={data.disposalTrend} label="Disposed" color="#6b7280" />
        </div>
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Wastage trend
          </h4>
          <MonthlyTrendChart points={data.wastageTrend} label="Wasted" color="#f97316" />
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Wastage by blood group
          </h4>
          <LabelCountChart rows={data.wastageByBloodGroup} label="Units" color="#f97316" />
        </div>
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Wastage by component
          </h4>
          <LabelCountChart rows={data.wastageByComponent} label="Units" color="#f97316" />
        </div>
        <div>
          <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            Disposal reasons
          </h4>
          <LabelCountChart rows={data.disposalReasons} label="Units" color="#6b7280" />
        </div>
      </div>
    </div>
  );
}

function ActivityList({
  title,
  items,
}: {
  title: string;
  items: BloodBankDashboardActivity["collections"];
}) {
  return (
    <div>
      <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
        {title}
      </h4>
      {items.length === 0 ? (
        <p className="text-xs text-gray-400 dark:text-zinc-500">Nothing yet.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={`${item.reference}-${item.occurredAt}`} className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {item.reference}
                </div>
                <div className="flex items-center gap-1.5 text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  {item.bloodGroup ? <BloodGroupBadge group={item.bloodGroup} /> : null}
                  {item.unitNumber ? <span>{item.unitNumber}</span> : null}
                  <span>{formatDateTime(item.occurredAt)}</span>
                </div>
              </div>
              {item.status ? <BloodBankStatusBadge status={item.status} /> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ActivityPanel({ data }: { data: BloodBankDashboardActivity }) {
  const empty =
    data.collections.length === 0 &&
    data.issues.length === 0 &&
    data.transfusions.length === 0 &&
    data.audit.length === 0;
  if (empty) {
    return <BloodBankEmptyState title="No recent activity" />;
  }
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
      <ActivityList title="Collections" items={data.collections} />
      <ActivityList title="Issues" items={data.issues} />
      <ActivityList title="Transfusions" items={data.transfusions} />
      <div>
        <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          Audit trail
        </h4>
        {data.audit.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-zinc-500">Nothing yet.</p>
        ) : (
          <ul className="space-y-2">
            {data.audit.map((entry) => (
              <li key={entry.id}>
                <div className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {humanizeStatus(entry.action)}
                </div>
                <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  {humanizeStatus(entry.entityType)} · {formatDateTime(entry.createdAt)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
