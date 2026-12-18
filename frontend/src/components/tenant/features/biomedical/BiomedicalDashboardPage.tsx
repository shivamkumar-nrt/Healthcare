"use client";

import { AlertTriangle } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { biomedicalService } from "@/services/biomedical.service";
import { BiomedicalLayout } from "./BiomedicalLayout";
import { fmtDateTime, fmtPercent, Panel, Pill, Tile, useBmeBranch, useBmeLoad } from "./shared";

export function BiomedicalDashboardPage() {
  const branchId = useBmeBranch();
  const { navigateTo } = useTenantDashboardContext();
  const { data, loading, error, reload } = useBmeLoad(() => biomedicalService.dashboard(branchId), [branchId]);
  const openTickets = data?.openTicketsByPriority.reduce((s, p) => s + p.count, 0) ?? 0;

  return (
    <BiomedicalLayout title="Equipment Dashboard" onReload={reload} isReloading={loading}>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {data && (
        <>
          {data.criticalDown.length > 0 && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/40">
              <div className="mb-2 flex items-center gap-2 text-sm text-red-800 dark:text-red-300" style={{ fontWeight: 600 }}>
                <AlertTriangle className="h-4 w-4" /> Critical equipment down ({data.criticalDown.length})
              </div>
              <ul className="space-y-1 text-sm text-red-900 dark:text-red-200">
                {data.criticalDown.map((d) => (
                  <li key={d.equipmentId} className="flex flex-wrap items-center gap-x-3">
                    <span style={{ fontWeight: 600 }}>
                      {d.assetCode} · {d.name}
                    </span>
                    <span>{d.wardName ?? "No ward"}</span>
                    <span>since {fmtDateTime(d.since)}</span>
                    {d.ticketNumber && (
                      <button
                        type="button"
                        className="underline"
                        onClick={() => navigateTo(`/biomedical/complaints?ticket=${encodeURIComponent(d.ticketNumber)}`)}
                      >
                        {d.ticketNumber}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Tile label="Equipment in register" value={data.totalEquipment} onClick={() => navigateTo("/biomedical/equipment")} />
            <Tile
              label="Critical uptime (this month)"
              value={fmtPercent(data.criticalUptimePercent)}
              tone={data.criticalUptimePercent === null ? undefined : data.criticalUptimePercent >= 98 ? "green" : data.criticalUptimePercent >= 95 ? "amber" : "red"}
            />
            <Tile label="Open complaints" value={openTickets} tone={openTickets ? "amber" : undefined} onClick={() => navigateTo("/biomedical/complaints")} />
            <Tile label="PM overdue" value={data.pmOverdue} tone={data.pmOverdue ? "red" : "green"} onClick={() => navigateTo("/biomedical/maintenance?due=Overdue")} />
            <Tile label="PM due soon" value={data.pmDueSoon} tone={data.pmDueSoon ? "amber" : undefined} onClick={() => navigateTo("/biomedical/maintenance?due=Due")} />
            <Tile
              label="Calibration expired / failed"
              value={data.calibrationExpired}
              tone={data.calibrationExpired ? "red" : "green"}
              onClick={() => navigateTo("/biomedical/maintenance?tab=calibration&state=Expired")}
            />
            <Tile
              label="Calibration expiring"
              value={data.calibrationExpiring}
              tone={data.calibrationExpiring ? "amber" : undefined}
              onClick={() => navigateTo("/biomedical/maintenance?tab=calibration&state=Expiring")}
            />
            <Tile
              label="Never calibrated"
              value={data.calibrationNever}
              tone={data.calibrationNever ? "amber" : undefined}
              onClick={() => navigateTo("/biomedical/maintenance?tab=calibration&state=Never")}
            />
            <Tile
              label="AMC / CMC expiring"
              value={data.contractsExpiring}
              tone={data.contractsExpiring ? "amber" : undefined}
              onClick={() => navigateTo("/biomedical/contracts?state=Expiring")}
            />
            <Tile label="Items with no live contract" value={data.itemsWithoutContract} hint="No warranty, AMC or CMC today" />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Equipment by status">
              {data.byStatus.length === 0 ? (
                <p className="text-sm text-gray-500">No equipment yet.</p>
              ) : (
                <ul className="space-y-2">
                  {data.byStatus.map((s) => (
                    <li key={s.label} className="flex items-center gap-3">
                      <div className="w-36">
                        <Pill label={s.label} />
                      </div>
                      <div className="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-zinc-800">
                        <div
                          className="h-full rounded bg-gray-400 dark:bg-zinc-500"
                          style={{ width: `${Math.max(2, (s.count / Math.max(1, data.totalEquipment)) * 100)}%` }}
                        />
                      </div>
                      <span className="w-8 text-right text-sm tabular-nums">{s.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Open complaints by priority">
              <ul className="space-y-2">
                {data.openTicketsByPriority
                  .slice()
                  .reverse()
                  .map((p) => (
                    <li key={p.label} className="flex items-center justify-between">
                      <Pill label={p.label} />
                      <span className="text-sm tabular-nums">{p.count}</span>
                    </li>
                  ))}
              </ul>
            </Panel>
          </div>
        </>
      )}
    </BiomedicalLayout>
  );
}
