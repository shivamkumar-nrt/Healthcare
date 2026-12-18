"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  ipdReportsService,
  type CensusReport,
  type FinancialReport,
  type MarReport,
  type MlcRegisterReport,
  type ReadmissionsReport,
  type ReportExportTable,
  type ReportKind,
  type RevenueLine,
  type VisitsReport,
} from "@/services/ipd-reports.service";
import { formatMoney } from "./billing.helpers";
import { base64ToBytes, dayLabel, formatPercent, presetRange, PRESET_LABELS, seriesMax, toCsv, type RangePreset } from "./reports.helpers";

const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : "Could not load the report.");

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * A CSV the server built. The statutory registers go through this rather than
 * through `toCsv` in the browser, so the file an auditor is handed is the same
 * file whatever the screen happens to have loaded.
 */
async function downloadFromServer(
  table: ReportExportTable,
  from: string,
  to: string,
  windowDays?: number,
) {
  const file = await ipdReportsService.export(table, from, to, windowDays);
  // `.slice()` hands Blob a plain ArrayBuffer; a Uint8Array over a generic
  // ArrayBufferLike is not a BlobPart under this TypeScript's lib.
  const url = URL.createObjectURL(
    new Blob([base64ToBytes(file.base64).slice().buffer], {
      type: `${file.contentType};charset=utf-8`,
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  link.click();
  URL.revokeObjectURL(url);
}

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "Never";

function Tile({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
      <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{label}</div>
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
        {value}
      </div>
      {hint && <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{hint}</div>}
    </div>
  );
}

function Section({ title, onDownload, children }: { title: string; onDownload?: () => void; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {title}
        </h3>
        {onDownload && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onDownload}>
            <Download className="mr-1 h-3.5 w-3.5" /> CSV
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (rows.length === 0) return <p className="text-xs text-gray-500 dark:text-zinc-400">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <table className="w-full text-xs">
        <thead className="bg-gray-50 text-left text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-t border-gray-100 dark:border-zinc-800">
              {row.map((cell, i) => (
                <td key={i} className={`px-3 py-2 text-gray-900 dark:text-white ${i > 0 ? "text-right" : ""}`}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Two series as bars, one row per day. */
function Bars({ rows, a, b }: { rows: { day: string; a: number; b: number }[]; a: string; b: string }) {
  const max = seriesMax(rows.flatMap((r) => [r.a, r.b]));
  return (
    <div className="space-y-1">
      <div className="flex gap-3 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ backgroundColor: "var(--brand-primary)" }} />{a}</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-gray-400" />{b}</span>
      </div>
      {rows.map((r) => (
        <div key={r.day} className="flex items-center gap-2 text-[0.6875rem]">
          <span className="w-12 shrink-0 text-gray-500 dark:text-zinc-400">{dayLabel(r.day)}</span>
          <div className="flex-1 space-y-0.5">
            <div className="h-1.5 rounded-sm" style={{ width: `${(r.a / max) * 100}%`, backgroundColor: "var(--brand-primary)" }} />
            <div className="h-1.5 rounded-sm bg-gray-400" style={{ width: `${(r.b / max) * 100}%` }} />
          </div>
          <span className="w-12 shrink-0 text-right text-gray-700 dark:text-zinc-300">
            {r.a} / {r.b}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Reports over the in-patient record: occupancy, medication chart, visits, money. */
export function IPDReportsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const [preset, setPreset] = useState<RangePreset | "custom">("last30");
  const [range, setRange] = useState(() => presetRange("last30", new Date()));
  const [tab, setTab] = useState<ReportKind>("census");
  // Only the readmission report asks about this, but it belongs with the range.
  const [windowDays, setWindowDays] = useState(30);
  const [reloadKey, setReloadKey] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; data: unknown } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const key = `${tab}|${range.from}|${range.to}|${windowDays}|${reloadKey}`;
  useEffect(() => {
    let alive = true;
    ipdReportsService
      .get<unknown>(tab, range.from, range.to, windowDays)
      .then((data) => {
        if (!alive) return;
        setLoaded({ key, data });
        setError(null);
      })
      .catch((e) => alive && setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [key, tab, range.from, range.to, windowDays]);

  const data = loaded?.key === key ? loaded.data : null;
  const choose = (next: RangePreset) => {
    setPreset(next);
    setRange(presetRange(next, new Date()));
  };
  const rangeOk = range.from && range.to && range.from <= range.to;
  const file = (name: string) => `ipd-${name}-${range.from}-to-${range.to}.csv`;

  const body = useMemo(() => {
    if (error && !data) return <p className="text-xs text-red-600 dark:text-red-400">{error}</p>;
    if (!data) {
      return (
        <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the report...
        </p>
      );
    }
    if (tab === "census") return <Census r={data as CensusReport} file={file} />;
    if (tab === "mar") return <Mar r={data as MarReport} file={file} />;
    if (tab === "visits") return <Visits r={data as VisitsReport} file={file} />;
    if (tab === "readmissions") return <Readmissions r={data as ReadmissionsReport} range={range} />;
    if (tab === "mlc-register") return <MlcRegister r={data as MlcRegisterReport} range={range} />;
    return <Financial r={data as FinancialReport} file={file} range={range} />;
    // `file` and `range` only depend on the range, which is in the key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, error, tab]);

  return (
    <>
      <PageHeader
        title="IPD Reports"
        breadcrumbs={[{ label: "IPD", onClick: () => navigateTo("/ipd/dashboard") }, { label: "Reports" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(PRESET_LABELS) as RangePreset[]).map((p) => (
            <Button key={p} size="sm" variant={preset === p ? "default" : "outline"} className={preset === p ? "text-white" : ""} style={preset === p ? { backgroundColor: "var(--brand-primary)" } : undefined} onClick={() => choose(p)}>
              {PRESET_LABELS[p]}
            </Button>
          ))}
          <Input type="date" aria-label="From" className="h-8 w-36 text-sm" value={range.from} max={range.to} onChange={(e) => { setPreset("custom"); setRange((r) => ({ ...r, from: e.target.value })); }} />
          <span className="text-xs text-gray-500">to</span>
          <Input type="date" aria-label="To" className="h-8 w-36 text-sm" value={range.to} min={range.from} onChange={(e) => { setPreset("custom"); setRange((r) => ({ ...r, to: e.target.value })); }} />
          <Button variant="ghost" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
          {tab === "readmissions" && (
            <label className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
              Within
              <Input
                type="number"
                aria-label="Readmission window in days"
                className="h-8 w-20 text-sm"
                min={1}
                max={365}
                value={windowDays}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isInteger(next) && next >= 1 && next <= 365) setWindowDays(next);
                }}
              />
              days of discharge
            </label>
          )}
          {!rangeOk && <span className="text-xs text-red-600">Choose a start day on or before the end day.</span>}
        </div>

        <Tabs value={tab} onValueChange={(v) => { setLoaded(null); setTab(v as ReportKind); }}>
          <TabsList>
            <TabsTrigger value="census">Occupancy &amp; flow</TabsTrigger>
            <TabsTrigger value="mar">Medication chart</TabsTrigger>
            <TabsTrigger value="visits">Doctor visits</TabsTrigger>
            <TabsTrigger value="financial">Money</TabsTrigger>
            <TabsTrigger value="readmissions">Readmissions</TabsTrigger>
            <TabsTrigger value="mlc-register">MLC register</TabsTrigger>
          </TabsList>
          <TabsContent value={tab} className="pt-4">
            {rangeOk ? body : null}
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}

type FileName = (name: string) => string;

function Census({ r, file }: { r: CensusReport; file: FileName }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="In-patients now" value={r.now.inpatients} />
        <Tile label="Beds occupied" value={`${r.now.occupied} / ${r.now.beds}`} hint={formatPercent(r.now.occupancyPercent)} />
        <Tile label="Admissions in the period" value={r.period.admissions} />
        <Tile label="Average stay" value={r.period.averageStayDays === null ? "—" : `${r.period.averageStayDays} days`} hint="Of those who left in the period" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Discharged" value={r.period.discharged} />
        <Tile label="Left against advice" value={r.period.leftAgainstAdvice} />
        <Tile label="Referred out" value={r.period.referredOut} />
        <Tile label="Expired" value={r.period.expired} />
      </div>
      <Section
        title="Beds by ward, now"
        onDownload={() => download(file("occupancy"), toCsv([{ header: "Ward", value: (w: CensusReport["wards"][number]) => w.ward }, { header: "Beds", value: (w: CensusReport["wards"][number]) => w.beds }, { header: "Occupied", value: (w: CensusReport["wards"][number]) => w.occupied }, { header: "Vacant", value: (w: CensusReport["wards"][number]) => w.vacant }, { header: "Other", value: (w: CensusReport["wards"][number]) => w.other }, { header: "Occupancy %", value: (w: CensusReport["wards"][number]) => w.occupancyPercent }] as never, r.wards))}
      >
        <Table head={["Ward", "Beds", "Occupied", "Vacant", "Other", "Occupancy"]} empty="No beds are set up." rows={r.wards.map((w) => [w.ward, w.beds, w.occupied, w.vacant, w.other, formatPercent(w.occupancyPercent)])} />
      </Section>
      <Section
        title="Admissions and discharges by day"
        onDownload={() => download(file("daily-flow"), toCsv([{ header: "Day", value: (d: CensusReport["daily"][number]) => d.day }, { header: "Admissions", value: (d: CensusReport["daily"][number]) => d.admissions }, { header: "Discharges", value: (d: CensusReport["daily"][number]) => d.discharges }] as never, r.daily))}
      >
        <Bars rows={r.daily.map((d) => ({ day: d.day, a: d.admissions, b: d.discharges }))} a="Admissions" b="Discharges" />
      </Section>
    </div>
  );
}

function Mar({ r, file }: { r: MarReport; file: FileName }) {
  const t = r.totals;
  return (
    <div className="space-y-6">
      <p className="text-xs text-gray-600 dark:text-zinc-400">
        A dose is on time when it is given within {r.onTimeWindowMinutes} minutes of its scheduled time. Held, refused and omitted doses are handled, not missed; a missed or long-overdue dose is the failure. As-needed (PRN) doses are not counted as due.
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Doses due" value={t.due} />
        <Tile label="Given on time" value={formatPercent(t.onTimeRate)} hint={`${t.onTime} doses`} />
        <Tile label="Given at all" value={formatPercent(t.givenRate)} hint={`${t.onTime + t.late} doses`} />
        <Tile label="Missed" value={formatPercent(t.missedRate)} hint={`${t.missed} doses`} />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Given late" value={t.late} />
        <Tile label="Held, refused or omitted" value={t.notGiven} />
        <Tile label="High-alert doses given" value={t.highAlertGiven} hint={t.highAlertWithoutSecondCheck > 0 ? `${t.highAlertWithoutSecondCheck} without a second check` : "All second-checked"} />
        <Tile label="As-needed doses given" value={t.prnGiven} />
      </div>
      <Section
        title="By ward"
        onDownload={() => download(file("medication-chart"), toCsv([{ header: "Ward", value: (w: MarReport["wards"][number]) => w.ward }, { header: "Due", value: (w: MarReport["wards"][number]) => w.due }, { header: "On time", value: (w: MarReport["wards"][number]) => w.onTime }, { header: "Late", value: (w: MarReport["wards"][number]) => w.late }, { header: "Not given", value: (w: MarReport["wards"][number]) => w.notGiven }, { header: "Missed", value: (w: MarReport["wards"][number]) => w.missed }, { header: "On time %", value: (w: MarReport["wards"][number]) => w.onTimeRate }, { header: "High-alert without second check", value: (w: MarReport["wards"][number]) => w.highAlertWithoutSecondCheck }] as never, r.wards))}
      >
        <Table head={["Ward", "Due", "On time", "Late", "Not given", "Missed", "On time %", "No 2nd check"]} empty="No doses were scheduled in this period." rows={r.wards.map((w) => [w.ward, w.due, w.onTime, w.late, w.notGiven, w.missed, formatPercent(w.onTimeRate), w.highAlertWithoutSecondCheck])} />
      </Section>
      <Section title="Why doses were not given">
        <Table head={["Reason", "Doses"]} empty="Every dose due was given or is still pending." rows={r.notGivenReasons.map((x) => [x.reason, x.count])} />
      </Section>
    </div>
  );
}

function Visits({ r, file }: { r: VisitsReport; file: FileName }) {
  return (
    <div className="space-y-6">
      <Section
        title="Visits by doctor"
        onDownload={() => download(file("doctor-visits"), toCsv([{ header: "Doctor", value: (d: VisitsReport["doctors"][number]) => d.doctor }, { header: "Visits", value: (d: VisitsReport["doctors"][number]) => d.visits }, { header: "Patients seen", value: (d: VisitsReport["doctors"][number]) => d.patientsSeen }, { header: "Average minutes", value: (d: VisitsReport["doctors"][number]) => d.averageMinutes }, { header: "Notes signed", value: (d: VisitsReport["doctors"][number]) => d.notesSigned }] as never, r.doctors))}
      >
        <Table head={["Doctor", "Visits", "Patients seen", "Avg minutes", "Notes signed"]} empty="No doctor visits were logged in this period." rows={r.doctors.map((d) => [d.doctor, d.visits, d.patientsSeen, d.averageMinutes ?? "—", d.notesSigned])} />
      </Section>
      <Section
        title="Admitted patients not seen by a doctor in the last 24 hours"
        onDownload={() => download(file("not-seen"), toCsv([{ header: "Admission", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.admissionNumber }, { header: "Patient", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.patient }, { header: "Ward", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.ward }, { header: "Bed", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.bed }, { header: "Doctor", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.doctor }, { header: "Last seen", value: (p: VisitsReport["notSeenIn24Hours"][number]) => p.lastVisitAt }] as never, r.notSeenIn24Hours))}
      >
        <Table head={["Patient", "Ward / bed", "Doctor", "Last seen"]} empty="Every admitted patient has been seen in the last 24 hours." rows={r.notSeenIn24Hours.map((p) => [`${p.patient} (${p.admissionNumber})`, `${p.ward} / ${p.bed}`, p.doctor, when(p.lastVisitAt)])} />
      </Section>
      <Section title="Visits by day">
        <Bars rows={r.daily.map((d) => ({ day: d.day, a: d.visits, b: 0 }))} a="Visits" b="" />
      </Section>
    </div>
  );
}

type Range = { from: string; to: string };

function Financial({ r, file, range }: { r: FinancialReport; file: FileName; range: Range }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Charges for the period" value={formatMoney(r.charges.total)} hint="By service date, after reversals" />
        <Tile label="Bills issued" value={r.bills.issued} hint={formatMoney(r.bills.netAmount)} />
        <Tile label="Deposits, net" value={formatMoney(r.deposits.net)} hint={`${formatMoney(r.deposits.received)} in, ${formatMoney(r.deposits.refunded)} refunded`} />
        <Tile label="Discount given" value={formatMoney(r.bills.discountGiven)} />
      </div>
      <Section
        title="Charges by type"
        onDownload={() => download(file("charges"), toCsv([{ header: "Type", value: (c: FinancialReport["charges"]["byType"][number]) => c.chargeType }, { header: "Lines", value: (c: FinancialReport["charges"]["byType"][number]) => c.lines }, { header: "Amount", value: (c: FinancialReport["charges"]["byType"][number]) => c.amount }, { header: "GST", value: (c: FinancialReport["charges"]["byType"][number]) => c.tax }, { header: "Total", value: (c: FinancialReport["charges"]["byType"][number]) => c.total }] as never, r.charges.byType))}
      >
        <Table head={["Type", "Lines", "Amount", "GST", "Total"]} empty="No charges were posted in this period." rows={r.charges.byType.map((c) => [c.chargeType, c.lines, formatMoney(c.amount), formatMoney(c.tax), formatMoney(c.total)])} />
      </Section>
      <Revenue
        title="Revenue by doctor"
        column="Doctor"
        rows={r.revenueByDoctor}
        empty="No charges in this period carry a treating doctor."
        onDownload={() => downloadFromServer("revenue-by-doctor", range.from, range.to)}
      />
      <Revenue
        title="Revenue by department"
        column="Department"
        rows={r.revenueByDepartment}
        empty="No charges in this period carry a department."
        onDownload={() => downloadFromServer("revenue-by-department", range.from, range.to)}
      />
      <Section title="Payments received on bills, by method">
        <Table head={["Method", "Received"]} empty="No payments were taken in this period." rows={r.paymentsByMethod.map((p) => [p.method, formatMoney(p.total)])} />
      </Section>
      <Section
        title="Bills still unpaid (as of now)"
        onDownload={() => download(file("outstanding"), toCsv([{ header: "Bill", value: (b: FinancialReport["outstandingBills"][number]) => b.billNumber }, { header: "Admission", value: (b: FinancialReport["outstandingBills"][number]) => b.admissionNumber }, { header: "Patient", value: (b: FinancialReport["outstandingBills"][number]) => b.patient }, { header: "Net", value: (b: FinancialReport["outstandingBills"][number]) => b.netAmount }, { header: "Paid", value: (b: FinancialReport["outstandingBills"][number]) => b.paid }, { header: "Due", value: (b: FinancialReport["outstandingBills"][number]) => b.due }] as never, r.outstandingBills))}
      >
        <Table head={["Bill", "Patient", "Net", "Paid", "Due"]} empty="Every issued bill is paid." rows={r.outstandingBills.map((b) => [b.billNumber, `${b.patient} (${b.admissionNumber})`, formatMoney(b.netAmount), formatMoney(b.paid), formatMoney(b.due)])} />
      </Section>
    </div>
  );
}

/**
 * A revenue split. The charge itself only knows what kind of charge it is, so
 * both splits are attributed through the admission - which is what carries the
 * treating doctor and the department.
 */
function Revenue({
  title,
  column,
  rows,
  empty,
  onDownload,
}: {
  title: string;
  column: string;
  rows: RevenueLine[];
  empty: string;
  onDownload: () => void;
}) {
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  return (
    <Section title={title} onDownload={onDownload}>
      <Table
        head={[column, "Charge lines", "Amount", "GST", "Total"]}
        empty={empty}
        rows={[
          ...rows.map((row) => [row.name, row.lines, formatMoney(row.amount), formatMoney(row.tax), formatMoney(row.total)]),
          ...(rows.length > 1 ? [["All", rows.reduce((sum, row) => sum + row.lines, 0), "", "", formatMoney(total)]] : []),
        ]}
      />
    </Section>
  );
}

/** Patients who came back within the window of going home. */
function Readmissions({ r, range }: { r: ReadmissionsReport; range: Range }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Admissions in the period" value={r.totals.admissions} />
        <Tile label="Of those, readmissions" value={r.totals.readmissions} hint={`Within ${r.windowDays} days of a discharge`} />
        <Tile label="Readmission rate" value={formatPercent(r.totals.readmissionPercent)} />
      </div>
      <Section title="Readmissions by ward">
        <Table
          head={["Ward", "Readmissions"]}
          empty="Nobody was readmitted in this period."
          rows={r.byWard.map((w) => [w.ward, w.readmissions])}
        />
      </Section>
      <Section
        title="Every readmission"
        onDownload={() => downloadFromServer("readmissions", range.from, range.to, r.windowDays)}
      >
        <Table
          head={["Patient", "Came back after", "This admission", "Previous stay", "Ward", "Doctor"]}
          empty="Nobody was readmitted in this period."
          rows={r.readmissions.map((row) => [
            `${row.patient} (${row.patientNumber})`,
            `${row.daysSinceDischarge} days`,
            <span key="now" className="whitespace-nowrap">
              {row.admissionNumber}
              <span className="block text-gray-500 dark:text-zinc-400">{day(row.admittedOn)}</span>
            </span>,
            <span key="prev" className="whitespace-nowrap">
              {row.previousAdmissionNumber} &middot; {row.previousOutcome}
              <span className="block text-gray-500 dark:text-zinc-400">{day(row.previousDischargedOn)}</span>
            </span>,
            row.ward || "—",
            row.doctor || "—",
          ])}
        />
      </Section>
    </div>
  );
}

/** The medico-legal case register for the period, in the order a register is kept. */
function MlcRegister({ r, range }: { r: MlcRegisterReport; range: Range }) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Medico-legal cases" value={r.totals.cases} />
        <Tile label="Without an MLC number" value={r.totals.missingMlcNumber} hint="Needs the number filling in" />
        <Tile label="Police not recorded as informed" value={r.totals.policeNotInformed} />
      </div>
      <Section
        title="Register"
        onDownload={() => downloadFromServer("mlc-register", range.from, range.to)}
      >
        <Table
          head={["MLC number", "Patient", "Admitted", "Police station", "Informed", "Officer", "Ward / bed", "Outcome"]}
          empty="No medico-legal case was admitted in this period."
          rows={r.cases.map((c) => [
            c.mlcNumber || <span key="none" className="text-red-600 dark:text-red-400">Not recorded</span>,
            <span key="who" className="whitespace-nowrap">
              {c.patient}
              <span className="block text-gray-500 dark:text-zinc-400">
                {[c.patientNumber, c.gender, c.ageYears === null ? null : `${c.ageYears}y`].filter(Boolean).join(" · ")}
              </span>
            </span>,
            <span key="in" className="whitespace-nowrap">
              {day(c.admittedOn)}
              <span className="block text-gray-500 dark:text-zinc-400">{c.admissionNumber}</span>
            </span>,
            c.policeStation || "—",
            c.policeInformedOn ? day(c.policeInformedOn) : <span key="no" className="text-red-600 dark:text-red-400">No</span>,
            c.officerName || "—",
            [c.ward, c.bed].filter(Boolean).join(" / ") || "—",
            c.outcome,
          ])}
        />
      </Section>
    </div>
  );
}
