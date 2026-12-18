"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  Clock,
  MapPin,
  Minus,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  Video,
} from "lucide-react";
import { motion } from "motion/react";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  buildAttentionItems,
  buildBillingLedger,
  buildHealthJourney,
  buildSafetyFlags,
  buildSparklinePoints,
  buildVisitSummary,
  buildVitalTrends,
  formatDayMonth,
  formatFullDate,
  formatRelativeDay,
  getRefillAlerts,
  getUpcomingAppointments,
  type PatientHomeTone,
} from "@/components/tenant/features/patient-portal/patient-home.helpers";
import {
  formatCurrencyAmount,
  formatCurrencySummary,
} from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import {
  humanise,
  packageProgressPercent,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import {
  buildPortalHealthSummary,
  clinicVitalLines,
  pickPortalClinicRecord,
} from "@/components/tenant/features/patient-portal/portal-clinic-cards.helpers";

/*
 * Home's left rail and health journey, shared by every portal tab so each one
 * is the same screen with different contents. They used to live inline in
 * Home, which is why the other tabs had neither.
 */

export const markToneClass: Record<PatientHomeTone, string> = {
  good: "text-emerald-600 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  critical: "text-rose-600 dark:text-rose-400",
  neutral: "text-gray-500 dark:text-zinc-400",
};

const tierClass: Record<string, string> = {
  Active:
    "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-800/40",
  Improving:
    "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-800/40",
  Resolved:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-800/40",
};

/* ── Primitives matching the reference's .card / .kv / .flag ─────────────── */

/** A card's empty state, worded as the clinic's Patient Detail words it. */
function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[0.75rem] text-gray-500 dark:text-zinc-400">
      {children}
    </p>
  );
}

function RailCard({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-[14px] border border-gray-200 bg-white px-[18px] py-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3
          className="text-[0.65625rem] uppercase tracking-[1.4px] text-gray-500 dark:text-zinc-400"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        {action}
      </div>
      {children}
    </div>
  );
}

function KvRow({
  label,
  value,
  tone = "neutral",
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  tone?: PatientHomeTone;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-dashed border-gray-200 py-1.5 text-[0.78125rem] last:border-b-0 dark:border-zinc-800">
      <span className="min-w-0 truncate text-gray-600 dark:text-zinc-400">
        {label}
      </span>
      <span
        className={`shrink-0 ${tone === "neutral" ? "text-gray-900 dark:text-white" : markToneClass[tone]}`}
        style={{ fontWeight: 600 }}
      >
        {value}
      </span>
    </div>
  );
}

function Flag({
  tone = "critical",
  children,
}: {
  tone?: "critical" | "warning";
  children: React.ReactNode;
}) {
  const wrap =
    tone === "warning"
      ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/40 dark:bg-amber-900/15 dark:text-amber-200"
      : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800/40 dark:bg-rose-900/15 dark:text-rose-200";

  return (
    <div
      className={`mt-1 flex gap-2 rounded-[10px] border px-[11px] py-[9px] text-[0.75rem] leading-snug ${wrap}`}
    >
      {children}
    </div>
  );
}

function Sparkline({
  series,
  tone,
}: {
  series: number[];
  tone: PatientHomeTone;
}) {
  const points = buildSparklinePoints(series, 100, 20, 2);
  if (!points) {
    return null;
  }

  const stroke =
    tone === "good"
      ? "#059669"
      : tone === "warning"
        ? "#d97706"
        : "var(--brand-primary)";

  return (
    <svg
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      className="h-4 w-[54px] shrink-0"
      aria-hidden="true"
    >
      <polyline
        points={points}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        opacity={0.85}
      />
    </svg>
  );
}

/**
 * The current time, ticking once a minute, so "next" moves on by itself when
 * a visit's time passes on a page left open.
 */
function useNow(intervalMs = 60_000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);

  return now;
}

/** True from the two-column breakpoint up; the rail only sticks there. */
function useIsWideLayout(): boolean {
  const [isWideLayout, setIsWideLayout] = useState(true);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 940px)");
    const update = () => setIsWideLayout(query.matches);

    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return isWideLayout;
}

/**
 * The left rail, on every view: next appointment and safety flags, then the
 * clinic's Patient Detail cards in the clinic's order (vitals, abnormal labs,
 * chief complaints, procedures, diagnoses, package, medication, communication
 * preference), then visits & billing. Every card shows, with its empty state.
 */
export function PortalSideRail({
  sticky = true,
}: {
  /** Off when the page does not scroll the window (Messages fills it). */
  sticky?: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData, healthRecords } = usePatientPortalData();
  const isWideLayout = useIsWideLayout();
  const now = useNow();
  const [ledgerOpen, setLedgerOpen] = useState(false);

  /**
   * A sticky rail taller than the space below the headers would pin its top and
   * push its last cards permanently off-screen, so it only sticks when it fits.
   */
  const railRef = useRef<HTMLElement | null>(null);
  const [railFits, setRailFits] = useState(true);

  useEffect(() => {
    const node = railRef.current;
    if (!node || typeof ResizeObserver === "undefined") {
      return;
    }

    const update = () => {
      const styles = getComputedStyle(node);
      const measure = (variable: string) =>
        Number.parseFloat(styles.getPropertyValue(variable)) || 0;
      // Both headers above the rail publish their measured height: the portal
      // chrome from the layout, the identity band from the desktop shell.
      setRailFits(
        node.scrollHeight <=
          window.innerHeight -
            measure("--portal-chrome-h") -
            measure("--portal-page-topbar-h") -
            28,
      );
    };

    const observer = new ResizeObserver(update);
    observer.observe(node);
    window.addEventListener("resize", update);
    update();

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  const { appointments, invoices, records, emr, clinics } = portalData;

  const preferredTenantSlug = searchParams.get("tenantSlug");
  const preferredClinicName =
    clinics.find((clinic) => clinic.slug === preferredTenantSlug)?.name ?? null;
  const patientBookPath = preferredTenantSlug
    ? `${patientPortalRoutes.book}?tenantSlug=${encodeURIComponent(preferredTenantSlug)}`
    : patientPortalRoutes.book;

  const nextAppointment =
    getUpcomingAppointments(appointments, preferredClinicName, now)[0] ?? null;
  const nextMeetingJoinUrl = nextAppointment?.meeting?.joinUrl ?? null;

  const pendingInvoices = useMemo(
    () => invoices.filter((invoice) => invoice.status === "Pending"),
    [invoices],
  );
  const activeMedications = useMemo(
    () =>
      emr.medications.filter((medication) => medication.status === "Active"),
    [emr.medications],
  );
  const refillAlerts = useMemo(
    () => getRefillAlerts(activeMedications),
    [activeMedications],
  );
  const flaggedRecords = useMemo(
    () => records.filter((record) => record.status === "Abnormal"),
    [records],
  );
  const vitalTrends = useMemo(() => buildVitalTrends(emr.vitals), [emr.vitals]);
  const safetyFlags = useMemo(() => buildSafetyFlags(portalData), [portalData]);
  // The clinic's own record for the clinic in view (else the first).
  const clinicRecord = useMemo(
    () => pickPortalClinicRecord(healthRecords, clinics, preferredTenantSlug),
    [clinics, healthRecords, preferredTenantSlug],
  );
  const sidebar = clinicRecord?.journey.sidebar ?? null;
  const clinicVitalRows = useMemo(
    () => clinicVitalLines(sidebar?.vitals ?? null),
    [sidebar],
  );
  // The same summary the Profile shows, so the two always agree (A207, A209).
  const healthSummary = useMemo(
    () => buildPortalHealthSummary(portalData, sidebar),
    [portalData, sidebar],
  );
  const diagnosisRows = healthSummary.diagnoses;
  const medicationRows = healthSummary.medications;
  const labDueMedication =
    sidebar?.medications.find((medication) =>
      medication.safetyFlags.includes("LAB_DUE"),
    ) ?? null;
  const lastContact = useMemo(() => {
    // Chat with the clinic counts too (A208); the journey's logged calls and
    // messages are the fallback for a record from before the field existed.
    const date =
      clinicRecord?.lastContactDate ??
      clinicRecord?.journey.records.find(
        (record) => record.category === "COMMUNICATION",
      )?.date;
    return date ? formatFullDate(date) : null;
  }, [clinicRecord]);
  const visitSummary = useMemo(
    () => buildVisitSummary(appointments),
    [appointments],
  );
  const ledgerSections = useMemo(
    () => buildBillingLedger(invoices, patientPortalRoutes.invoices),
    [invoices],
  );
  const pendingTotal = formatCurrencySummary(
    pendingInvoices.map((invoice) => ({
      amount: Number(invoice.amountDue ?? invoice.total ?? 0),
      currency: invoice.currency,
    })),
  );

  return (
    <aside
      ref={railRef}
      className={`hidden min-w-0 flex-col gap-3.5 lg:flex ${sticky && isWideLayout && railFits ? "sticky" : ""}`}
      style={
        sticky && isWideLayout && railFits
          ? {
              top: "calc(var(--portal-chrome-h, 0px) + var(--portal-page-topbar-h, 0px) + 14px)",
            }
          : undefined
      }
    >
      {/* Next appointment (reference .pkg slot) */}
      <RailCard title="Next appointment">
        {!nextAppointment && (
          <>
            <p className="text-[0.78125rem] text-gray-500 dark:text-zinc-400">
              Nothing booked yet.
            </p>
            <button
              className="mt-2.5 w-full rounded-[9px] bg-[var(--brand-primary)] px-3 py-2 text-[0.75rem] text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
              style={{ fontWeight: 600 }}
              onClick={() => router.push(patientBookPath)}
            >
              Book an appointment
            </button>
          </>
        )}

        {nextAppointment && (
          <>
            <b
              className="block text-[0.8125rem] text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {nextAppointment.doctorName}
            </b>
            <div className="mt-0.5 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
              {nextAppointment.department} · {nextAppointment.clinicName}
            </div>
            <div className="my-2 flex items-center gap-[7px] text-[0.71875rem] text-gray-600 dark:text-zinc-300">
              <span className="flex items-center gap-1">
                <CalendarDays className="h-3 w-3" />
                {formatDayMonth(nextAppointment.date)}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {nextAppointment.time}
              </span>
              <span className="flex items-center gap-1">
                {nextAppointment.type === "Video" ? (
                  <Video className="h-3 w-3" />
                ) : (
                  <MapPin className="h-3 w-3" />
                )}
                {nextAppointment.type}
              </span>
            </div>
            <div className="text-[0.71875rem] text-[var(--brand-primary-hover)] dark:text-[#7cc7e0]">
              {formatRelativeDay(nextAppointment.date)}
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                className="flex-1 rounded-[9px] bg-[var(--brand-primary)] px-3 py-2 text-[0.75rem] text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
                style={{ fontWeight: 600 }}
                onClick={() =>
                  router.push(
                    `${patientPortalRoutes.appointments}/${nextAppointment.id}`,
                  )
                }
              >
                Details
              </button>
              {nextMeetingJoinUrl && (
                <button
                  className="flex-1 rounded-[9px] border border-gray-200 px-3 py-2 text-[0.75rem] text-gray-700 transition-colors hover:bg-gray-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  style={{ fontWeight: 600 }}
                  onClick={() =>
                    window.open(
                      nextMeetingJoinUrl,
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                >
                  Join
                </button>
              )}
            </div>
          </>
        )}
      </RailCard>

      {/* Safety flags */}
      {/* Always shown, as the clinic's Safety flags card is. */}
      <RailCard title="Safety flags">
        {safetyFlags.allergies.length === 0 &&
        safetyFlags.history.length === 0 &&
        flaggedRecords.length === 0 ? (
          <EmptyLine>No allergies or flags recorded.</EmptyLine>
        ) : null}
        {safetyFlags.allergies.length > 0 && (
          <Flag>
            <ShieldAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              <b style={{ fontWeight: 600 }}>Allergies</b> —{" "}
              {safetyFlags.allergies.join(", ")}
            </span>
          </Flag>
        )}
        {flaggedRecords.length > 0 && (
          <Flag tone="warning">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              <b style={{ fontWeight: 600 }}>
                {flaggedRecords.length} report
                {flaggedRecords.length === 1 ? "" : "s"} flagged abnormal
              </b>{" "}
              — {flaggedRecords[0].title}
            </span>
          </Flag>
        )}
        {safetyFlags.history.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {safetyFlags.history.map((history) => (
              <span
                key={history}
                className="rounded-[12px] bg-gray-100 px-2 py-0.5 text-[0.65625rem] text-gray-600 dark:bg-zinc-800 dark:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                {history}
              </span>
            ))}
          </div>
        )}
      </RailCard>

      {/* Vitals (reference "Communication preference" slot) */}
      {vitalTrends.length > 0 ? (
        <RailCard
          title="Latest vitals"
          action={
            <button
              className="text-[0.65625rem] text-[var(--brand-primary)] hover:underline"
              style={{ fontWeight: 600 }}
              onClick={() => router.push(patientPortalRoutes.emr)}
            >
              Trends
            </button>
          }
        >
          {vitalTrends.map((vital) => {
            const DeltaIcon =
              vital.direction === "up"
                ? TrendingUp
                : vital.direction === "down"
                  ? TrendingDown
                  : Minus;
            return (
              <div
                key={vital.key}
                className="flex items-center justify-between gap-2 border-b border-dashed border-gray-200 py-1.5 last:border-b-0 dark:border-zinc-800"
              >
                <span className="min-w-0 truncate text-[0.78125rem] text-gray-600 dark:text-zinc-400">
                  {vital.label}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <Sparkline series={vital.series} tone={vital.tone} />
                  <span
                    className="text-[0.78125rem] text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {vital.value}
                  </span>
                  {vital.delta !== null && vital.delta !== 0 && (
                    <span
                      className={`flex items-center text-[0.65625rem] ${markToneClass[vital.tone]}`}
                      style={{ fontWeight: 600 }}
                    >
                      <DeltaIcon className="h-2.5 w-2.5" />
                      {Math.abs(Number(vital.delta.toFixed(1)))}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </RailCard>
      ) : (
        <RailCard title="Latest vitals">
          {clinicVitalRows.length === 0 ? (
            <EmptyLine>No vitals recorded.</EmptyLine>
          ) : (
            clinicVitalRows.map((row) => (
              <KvRow key={row.label} label={row.label} value={row.value} />
            ))
          )}
        </RailCard>
      )}

      {/* The clinic's Patient Detail cards, as the clinic sees them. */}
      <RailCard title="Abnormal labs">
        {!sidebar || sidebar.abnormalLabs.length === 0 ? (
          <EmptyLine>No out-of-range results.</EmptyLine>
        ) : (
          sidebar.abnormalLabs.map((result, index) => (
            <KvRow
              key={`${result.paramName}-${index}`}
              label={result.paramName}
              value={`${result.value}${result.unit ? ` ${result.unit}` : ""} · ${result.flag}`}
              tone={result.flag === "Critical" ? "critical" : "warning"}
            />
          ))
        )}
      </RailCard>

      <RailCard title="Chief complaints">
        {!sidebar || sidebar.chiefComplaints.length === 0 ? (
          <EmptyLine>Nothing recorded.</EmptyLine>
        ) : (
          <div className="flex flex-wrap gap-1">
            {sidebar.chiefComplaints.map((complaint) => (
              <span
                key={complaint}
                className="rounded-[12px] bg-gray-100 px-2 py-0.5 text-[0.71875rem] text-gray-700 dark:bg-zinc-800 dark:text-zinc-300"
              >
                {complaint}
              </span>
            ))}
          </div>
        )}
      </RailCard>

      <RailCard title="Procedures done">
        {!sidebar || sidebar.procedures.length === 0 ? (
          <EmptyLine>No procedures on record.</EmptyLine>
        ) : (
          sidebar.procedures.map((procedure, index) => (
            <KvRow
              key={`${procedure.name}-${index}`}
              label={procedure.name}
              value={procedure.date ? formatFullDate(procedure.date) : "—"}
            />
          ))
        )}
      </RailCard>

      <RailCard title="Active diagnoses">
        {diagnosisRows.length === 0 ? (
          <EmptyLine>No diagnosis on record.</EmptyLine>
        ) : (
          diagnosisRows.map((diagnosis) => (
            <div
              key={diagnosis.name}
              className="mb-[7px] rounded-[10px] bg-[#eaf6fb] px-[11px] py-[9px] last:mb-0 dark:bg-[var(--brand-primary)]/10"
            >
              {/* The whole name wraps: "Acute bronchitis, unspecified
                  (J20.9)" used to end at "unspecified ..." (A214). */}
              <div className="flex items-start justify-between gap-2">
                <span
                  className="min-w-0 break-words text-[0.8125rem] text-[var(--brand-primary-hover)] [overflow-wrap:anywhere] dark:text-[#7cc7e0]"
                  style={{ fontWeight: 600 }}
                >
                  {diagnosis.name}
                </span>
                {diagnosis.status && (
                  <span
                    className={`shrink-0 rounded-[10px] border px-2 py-0.5 text-[0.625rem] ${
                      tierClass[diagnosis.status] ??
                      "border-gray-200 bg-gray-50 text-gray-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    {diagnosis.status}
                  </span>
                )}
              </div>
              {diagnosis.detail ? (
                <div className="mt-1 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
                  {diagnosis.detail}
                </div>
              ) : null}
            </div>
          ))
        )}
      </RailCard>

      <RailCard title="Active package">
        {!sidebar?.activePackage ? (
          <EmptyLine>No active package.</EmptyLine>
        ) : (
          <>
            <b
              className="block text-[0.8125rem] text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {sidebar.activePackage.packageName}
            </b>
            <div className="my-1.5 h-[7px] overflow-hidden rounded-[5px] bg-gray-100 dark:bg-zinc-800">
              <i
                className="block h-full rounded-[5px] bg-[var(--brand-primary)]"
                style={{
                  width: `${packageProgressPercent(
                    sidebar.activePackage.sittingsCompleted,
                    sidebar.activePackage.sittingsPurchased,
                  )}%`,
                }}
              />
            </div>
            <div className="text-[0.71875rem] text-gray-500 dark:text-zinc-400">
              {sidebar.activePackage.sittingsCompleted} of{" "}
              {sidebar.activePackage.sittingsPurchased} sittings
              {sidebar.activePackage.nextDueDate
                ? ` · next due ${formatFullDate(sidebar.activePackage.nextDueDate)}`
                : ""}
              {` · valid till ${formatFullDate(sidebar.activePackage.expiryDate)}`}
            </div>
          </>
        )}
      </RailCard>

      {/* Current medication: the clinic's list, with the EMR's refill reminder. */}
      <RailCard title="Current medication">
        {medicationRows.length === 0 ? (
          <EmptyLine>No medications on record.</EmptyLine>
        ) : (
          medicationRows.map((medication) => (
            <KvRow
              key={medication.name}
              label={medication.name}
              value={medication.regimen}
            />
          ))
        )}
        {labDueMedication ? (
          <Flag tone="warning">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              <b style={{ fontWeight: 600 }}>
                {labDueMedication.monitoringLabs
                  ? `${labDueMedication.monitoringLabs} due`
                  : "Monitoring lab due"}
              </b>
              {labDueMedication.daysSinceLastLab !== null
                ? ` — ${labDueMedication.daysSinceLastLab} days since last`
                : " — none on record"}
            </span>
          </Flag>
        ) : null}
        {refillAlerts.length > 0 && (
          <Flag tone="warning">
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
            <span>
              <b style={{ fontWeight: 600 }}>
                Refill due — {refillAlerts.length} medicine
                {refillAlerts.length === 1 ? "" : "s"}
              </b>{" "}
              · {refillAlerts[0].name}{" "}
              {formatRelativeDay(refillAlerts[0].refillDate)}
            </span>
          </Flag>
        )}
      </RailCard>

      {clinicRecord ? (
        <RailCard title="Communication preference">
          <KvRow
            label="Preferred"
            value={humanise(clinicRecord.journey.header.preferredChannel)}
          />
          <KvRow
            label="Language"
            value={clinicRecord.journey.header.preferredLanguage.toUpperCase()}
          />
        </RailCard>
      ) : null}

      {/* Visits & billing (reference "Relationship" slot + collapsible ledger) */}
      <RailCard title="Visits & billing">
        <KvRow
          label="Total visits"
          value={`${visitSummary.totalVisits}${visitSummary.cancelledVisits > 0 ? ` · ${visitSummary.cancelledVisits} cancelled` : ""}`}
        />
        <KvRow
          label="Last visit"
          value={
            visitSummary.lastVisit
              ? formatFullDate(visitSummary.lastVisit)
              : "—"
          }
        />
        {pendingInvoices.length > 0 && (
          <KvRow label="Outstanding" value={pendingTotal} tone="warning" />
        )}
        {clinicRecord ? (
          <>
            <KvRow
              label="Records on file"
              value={clinicRecord.journey.counts.all}
            />
            <KvRow label="Last contact" value={lastContact ?? "—"} />
          </>
        ) : null}

        {ledgerSections.length > 0 && (
          <>
            <button
              className="mt-2.5 flex w-full items-center justify-between rounded-[9px] border border-gray-200 bg-gray-50 px-3 py-2 text-[0.75rem] text-gray-700 transition-colors hover:bg-gray-100 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-200 dark:hover:bg-zinc-800"
              style={{ fontWeight: 600 }}
              onClick={() => setLedgerOpen((open) => !open)}
              aria-expanded={ledgerOpen}
            >
              Billing history
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${ledgerOpen ? "rotate-180" : ""}`}
              />
            </button>

            {ledgerOpen && (
              <div className="mt-2.5">
                {ledgerSections.map((section) => (
                  <div
                    key={section.key}
                    className="mb-2.5 overflow-hidden rounded-[9px] border border-gray-200 last:mb-0 dark:border-zinc-800"
                  >
                    <div
                      className="flex items-center justify-between bg-[#eaf6fb] px-[11px] py-[7px] text-[0.6875rem] uppercase tracking-[0.6px] text-[var(--brand-primary-hover)] dark:bg-[var(--brand-primary)]/10 dark:text-[#7cc7e0]"
                      style={{ fontWeight: 600 }}
                    >
                      <span>{section.title}</span>
                      <span>
                        {formatCurrencyAmount(section.total, section.currency)}
                      </span>
                    </div>
                    {section.items.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        className="grid w-full grid-cols-[48px_1fr_auto] items-center gap-2 border-t border-dashed border-gray-200 px-[11px] py-1.5 text-left text-[0.75rem] text-gray-600 transition-colors hover:bg-gray-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800/50"
                        onClick={() => router.push(item.href)}
                      >
                        <span className="text-[0.65625rem] text-gray-400 dark:text-zinc-500">
                          {formatDayMonth(item.date)}
                        </span>
                        <span className="min-w-0 truncate">{item.label}</span>
                        <span
                          className="text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {formatCurrencyAmount(item.amount, item.currency)}
                        </span>
                      </button>
                    ))}
                    {section.items.length > 4 && (
                      <button
                        className="w-full border-t border-dashed border-gray-200 px-[11px] py-[7px] text-left text-[0.65625rem] text-[var(--brand-primary)] hover:underline dark:border-zinc-800"
                        style={{ fontWeight: 600 }}
                        onClick={() =>
                          router.push(patientPortalRoutes.invoices)
                        }
                      >
                        View all {section.items.length} invoices
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </RailCard>

    </aside>
  );
}

/** The health journey card and anything needing attention, above the tabs. */
export function PortalJourneyPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { portalData } = usePatientPortalData();

  const preferredTenantSlug = searchParams.get("tenantSlug");
  const patientBookPath = preferredTenantSlug
    ? `${patientPortalRoutes.book}?tenantSlug=${encodeURIComponent(preferredTenantSlug)}`
    : patientPortalRoutes.book;

  const now = useNow();
  const journey = useMemo(
    () => buildHealthJourney(portalData, now),
    [portalData, now],
  );
  const attentionItems = useMemo(
    () =>
      buildAttentionItems(portalData, {
        invoices: patientPortalRoutes.invoices,
        appointments: patientPortalRoutes.appointments,
        prescriptions: patientPortalRoutes.prescriptions,
        records: patientPortalRoutes.records,
        book: patientBookPath,
      }),
    [portalData, patientBookPath],
  );

  return (
    <div className="hidden lg:block">
      {/* Health journey (reference .ai-card) */}
      {journey.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="mb-4 rounded-[14px] border border-[#cfe7f2] bg-gradient-to-br from-[#fbfdff] to-[#eaf6fb] px-[22px] py-[18px] dark:border-[var(--brand-primary)]/20 dark:from-[#0f1a20] dark:to-[#12222b]"
        >
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <span
              className="text-[0.65625rem] uppercase tracking-[1.2px] text-[var(--brand-primary-hover)] dark:text-[#7cc7e0]"
              style={{ fontWeight: 600 }}
            >
              Health journey — point-wise
            </span>
            <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              Built from your visit notes · updated after every visit
            </span>
          </div>
          <ul>
            {journey.map((entry) => (
              <li
                key={entry.id}
                className="flex gap-3 border-b border-dashed border-[#d8ebf3] py-[7px] text-[0.8125rem] leading-[1.55] last:border-b-0 dark:border-[var(--brand-primary)]/15"
              >
                <span
                  className={`min-w-[66px] shrink-0 pt-0.5 text-[0.6875rem] ${
                    entry.isOpen
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-[var(--brand-primary)]"
                  }`}
                  style={{ fontWeight: 500 }}
                >
                  {entry.dateLabel}
                </span>
                <span
                  className={
                    entry.isOpen
                      ? "text-amber-800 dark:text-amber-300"
                      : "text-gray-700 dark:text-zinc-300"
                  }
                >
                  <b
                    className={
                      entry.isOpen
                        ? "text-amber-900 dark:text-amber-200"
                        : "text-[var(--brand-primary-hover)] dark:text-[#7cc7e0]"
                    }
                    style={{ fontWeight: 600 }}
                  >
                    {entry.headline}
                  </b>
                  {entry.body ? ` — ${entry.body}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </motion.div>
      )}

      {/* Attention flags mirror the reference's inline alert treatment */}
      {attentionItems.length > 0 && (
        <div className="mb-3 flex flex-col gap-2">
          {attentionItems.map((item) => (
            <button
              key={item.id}
              className={`flex items-center gap-2 rounded-[10px] border px-[11px] py-[9px] text-left text-[0.75rem] transition-colors ${
                item.tone === "critical"
                  ? "border-rose-200 bg-rose-50 text-rose-900 hover:bg-rose-100 dark:border-rose-800/40 dark:bg-rose-900/15 dark:text-rose-200"
                  : "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800/40 dark:bg-amber-900/15 dark:text-amber-200"
              }`}
              onClick={() => router.push(item.href)}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                <b style={{ fontWeight: 600 }}>{item.title}</b>
                {item.detail ? ` · ${item.detail}` : ""}
              </span>
              <span
                className="shrink-0 text-[0.6875rem] underline-offset-2 hover:underline"
                style={{ fontWeight: 600 }}
              >
                {item.actionLabel}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
