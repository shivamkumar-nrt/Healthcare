"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { biomedicalService, type BmeContract, type BmeReport } from "@/services/biomedical.service";
import { BiomedicalLayout } from "./BiomedicalLayout";
import { allPages, downloadCsv } from "./csv";
import { FilterBar, fmtDate, fmtMinutes, fmtPercent, Panel, Pill, Table, td, Tile, todayIso, useBmeBranch, useBmeLoad } from "./shared";

function download(report: BmeReport) {
  downloadCsv(
    `biomedical-downtime-${report.from}-to-${report.to}.csv`,
    ["Asset code", "Equipment", "Category", "Ward", "Criticality", "Breakdowns", "Downtime (min)", "MTTR (min)", "Uptime %"],
    report.byEquipment.map((r) => [r.assetCode, r.name, r.categoryName, r.wardName, r.criticality, r.breakdowns, r.downtimeMinutes, r.mttrMinutes, r.uptimePercent]),
  );
}

function downloadRenewals(rows: BmeContract[], today: string) {
  downloadCsv(
    `contracts-to-renew-${today}.csv`,
    ["Asset code", "Equipment", "Type", "Vendor", "Contract no.", "Start", "End", "Days left", "Value"],
    rows.map((c) => [c.assetCode, c.equipmentName, c.contractType, c.vendorName, c.contractNumber, c.startDate, c.endDate, c.daysLeft, c.contractValue]),
  );
}

/** Contracts that ended or end soon with nothing later in place. Always as of today, not the report period. */
function ContractExpiryPanel({ rows, error, loading, today }: { rows: BmeContract[] | null; error: string | null; loading: boolean; today: string }) {
  return (
    <Panel title="Contracts to renew (as of today)">
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!!rows?.length && (
        <div className="mb-3 flex justify-end">
          <Button size="sm" variant="outline" onClick={() => downloadRenewals(rows, today)}>
            <Download className="mr-1 h-4 w-4" /> Download CSV
          </Button>
        </div>
      )}
      <Table
        head={["Equipment", "Type", "Vendor", "Contract no.", "Ends", "State"]}
        isEmpty={!rows?.length}
        loading={loading}
        empty="No contract has ended or is ending soon."
      >
        {(rows ?? []).map((c) => (
          <tr key={c.id}>
            <td className={td}>
              <div style={{ fontWeight: 600 }}>{c.equipmentName}</div>
              <div className="text-xs text-gray-500">{c.assetCode}</div>
            </td>
            <td className={td}>
              <Pill label={c.contractType} />
            </td>
            <td className={td}>{c.vendorName ?? "—"}</td>
            <td className={td}>{c.contractNumber ?? "—"}</td>
            <td className={td}>
              {fmtDate(c.endDate)}
              <div className="text-xs text-gray-500">{c.daysLeft < 0 ? `ended ${-c.daysLeft} days ago` : `${c.daysLeft} days left`}</div>
            </td>
            <td className={td}>
              <Pill label={c.state} />
            </td>
          </tr>
        ))}
      </Table>
    </Panel>
  );
}

export function BiomedicalReportsPage() {
  const branchId = useBmeBranch();
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const report = useBmeLoad(() => biomedicalService.report({ branchId, from, to }), [branchId, from, to]);
  const renewals = useBmeLoad(
    () => allPages((page, limit) => biomedicalService.contracts({ branchId, state: "Renewal", page, limit })),
    [branchId],
  );
  const reload = () => {
    void report.reload();
    void renewals.reload();
  };
  const r = report.data;
  return (
    <BiomedicalLayout title="Biomedical Reports" onReload={reload} isReloading={report.loading || renewals.loading}>
      <FilterBar>
        <label className="text-xs text-gray-500">
          From
          <Input type="date" className="mt-1 w-full md:w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="text-xs text-gray-500">
          To
          <Input type="date" className="mt-1 w-full md:w-40" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
        {r && (
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => download(r)}>
            <Download className="mr-1 h-4 w-4" /> Download CSV
          </Button>
        )}
      </FilterBar>
      {report.error && <p className="text-sm text-red-600">{report.error}</p>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Tile label="Complaints raised" value={r.ticketsRaised} />
            <Tile label="Breakdowns" value={r.breakdowns} tone={r.breakdowns ? "amber" : undefined} />
            <Tile label="Resolved" value={r.ticketsResolved} />
            <Tile label="MTTR (breakdowns)" value={fmtMinutes(r.mttrMinutes)} hint="Mean time to repair" />
            <Tile label="Total downtime" value={fmtMinutes(r.downtimeMinutes)} />
            <Tile label="PM visits done" value={r.pmVisitsDone} hint={r.pmVisitsFailed ? `${r.pmVisitsFailed} failed` : undefined} />
            <Tile
              label="PM compliance (today)"
              value={fmtPercent(r.pmCompliancePercent)}
              tone={r.pmCompliancePercent === null ? undefined : r.pmCompliancePercent >= 90 ? "green" : r.pmCompliancePercent >= 75 ? "amber" : "red"}
              hint="Active plans not overdue"
            />
            <Tile label="Calibrations done" value={r.calibrationsDone} />
            <Tile
              label="Calibration compliance (today)"
              value={fmtPercent(r.calibrationCompliancePercent)}
              tone={
                r.calibrationCompliancePercent === null ? undefined : r.calibrationCompliancePercent >= 90 ? "green" : r.calibrationCompliancePercent >= 75 ? "amber" : "red"
              }
              hint="Items with a valid certificate"
            />
          </div>

          <Panel title="Downtime by equipment">
            <Table
              head={["Equipment", "Category", "Ward", "Criticality", "Breakdowns", "Downtime", "MTTR", "Uptime"]}
              isEmpty={r.byEquipment.length === 0}
              empty="No downtime in this period."
            >
              {r.byEquipment.map((e) => (
                <tr key={e.equipmentId}>
                  <td className={td}>
                    <div style={{ fontWeight: 600 }}>{e.name}</div>
                    <div className="text-xs text-gray-500">{e.assetCode}</div>
                  </td>
                  <td className={td}>{e.categoryName}</td>
                  <td className={td}>{e.wardName ?? "—"}</td>
                  <td className={td}>
                    <Pill label={e.criticality} />
                  </td>
                  <td className={td}>{e.breakdowns}</td>
                  <td className={td}>{fmtMinutes(e.downtimeMinutes)}</td>
                  <td className={td}>{fmtMinutes(e.mttrMinutes)}</td>
                  <td className={td}>{fmtPercent(e.uptimePercent)}</td>
                </tr>
              ))}
            </Table>
          </Panel>

          <Panel title="By ward">
            <Table head={["Ward", "Branch", "Equipment", "Breakdowns", "Downtime"]} isEmpty={r.byWard.length === 0} empty="No equipment.">
              {r.byWard.map((w) => (
                <tr key={`${w.wardId ?? "none"}-${w.branchName}`}>
                  <td className={td}>{w.wardName}</td>
                  <td className={td}>{w.branchName}</td>
                  <td className={td}>{w.equipment}</td>
                  <td className={td}>{w.breakdowns}</td>
                  <td className={td}>{fmtMinutes(w.downtimeMinutes)}</td>
                </tr>
              ))}
            </Table>
          </Panel>
        </>
      )}
      <ContractExpiryPanel rows={renewals.data} error={renewals.error} loading={renewals.loading} today={today} />
    </BiomedicalLayout>
  );
}
