"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  getPatientDispensedMedications,
  getPatientLedger,
  type JourneyLedger,
  type PatientDispensedMedication,
  type JourneySidebar as JourneySidebarData,
  type LedgerSectionKey,
} from "@/services/patient-journey.service";
import {
  describeDispensedMedication,
  formatGradeDelta,
  gradeDeltaTone,
  humanise,
  packageProgressPercent,
} from "./journey.helpers";
import {
  PatientRecordDocuments,
  useCanViewPatientDocuments,
} from "../components/PatientRecordDocuments";
import { JourneyRegistrationDetails } from "./JourneyRegistrationDetails";

const TIER_STYLES: Record<string, string> = {
  MILD: "bg-[var(--journey-green-tint)] text-[var(--journey-green)] border-[#bcdfc9]",
  MODERATE: "bg-[var(--gold-soft)] text-[#8a6a1e] border-[#e5cf94]",
  SEVERE: "bg-[var(--journey-red-tint)] text-[var(--journey-red)] border-[#ecc7c9]",
};

const DELTA_STYLES: Record<string, string> = {
  good: "text-[var(--journey-green)] font-semibold",
  bad: "text-[var(--journey-red)] font-semibold",
  neutral: "text-[var(--journey-ink-soft)]",
};

const LEDGER_SECTIONS: Array<{ key: LedgerSectionKey; label: string }> = [
  { key: "consultations", label: "Consultations" },
  { key: "proceduresAndPackages", label: "Procedures & packages" },
  { key: "pharmacy", label: "Pharmacy" },
];

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[var(--journey-radius)] border border-[var(--journey-line)] bg-card px-[18px] py-4">
      <h3 className="journey-display mb-2.5 text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A dashed key/value line — the sidebar's workhorse row. */
function Kv({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-dashed border-[var(--journey-line)] py-1.5 text-[0.78125rem] last:border-none">
      <span className="text-[var(--journey-ink-soft)]">{label}</span>
      <b className="text-right font-semibold text-[var(--journey-ink)]">
        {value}
      </b>
    </div>
  );
}

function Flag({
  tone,
  children,
}: {
  tone: "red" | "gold";
  children: React.ReactNode;
}) {
  const styles =
    tone === "gold"
      ? "bg-[var(--gold-soft)] border-[#e5cf94] text-[#7a5c17]"
      : "bg-[var(--journey-red-tint)] border-[#ecc7c9] text-[#7e3438]";
  return (
    <div
      className={`mt-1 flex gap-2 rounded-[10px] border px-[11px] py-2.5 text-[0.75rem] ${styles}`}
    >
      {children}
    </div>
  );
}

/** How many dispensed lines the sidebar lists; the pharmacy holds the rest. */
const DISPENSED_LIST_LIMIT = 10;

/**
 * What the pharmacy actually handed over, under what was prescribed. Hidden when
 * nothing was dispensed, and on a 403 for a user without prescribing or
 * dispensing permission — the card above still says what is on record.
 */
function DispensedByPharmacy({ patientId }: { patientId: string }) {
  const [loaded, setLoaded] = useState<{
    patientId: string;
    rows: PatientDispensedMedication[];
  } | null>(null);

  useEffect(() => {
    let active = true;
    getPatientDispensedMedications(patientId, DISPENSED_LIST_LIMIT)
      .then((rows) => {
        if (active) setLoaded({ patientId, rows: rows ?? [] });
      })
      .catch(() => {
        if (active) setLoaded({ patientId, rows: [] });
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  const rows = loaded?.patientId === patientId ? loaded.rows : [];
  if (rows.length === 0) {
    return null;
  }

  return (
    <div className="mt-2.5">
      <h4 className="journey-display mb-1 text-[0.65625rem] font-semibold tracking-[1.4px] text-[var(--journey-ink-soft)] uppercase">
        Dispensed by pharmacy
      </h4>
      {rows.map(describeDispensedMedication).map((row) => (
        <Kv
          key={row.key}
          label={
            <>
              {row.date} · {row.medicine}
              {row.note ? (
                <span className="block text-[0.71875rem]">{row.note}</span>
              ) : null}
            </>
          }
          value={row.qty}
        />
      ))}
    </div>
  );
}

function formatAmount(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * The ledger. Nothing is fetched until it is opened, so no amount crosses the
 * network on a page that shows none by default.
 */
function BillingHistory({ patientId }: { patientId: string }) {
  const [open, setOpen] = useState(false);
  const [ledger, setLedger] = useState<JourneyLedger | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<LedgerSectionKey | null>(null);

  const load = async (section?: LedgerSectionKey) => {
    setLoading(true);
    try {
      setLedger(await getPatientLedger(patientId, section));
      setExpanded(section ?? null);
    } catch {
      toast.error("Could not load billing history");
    } finally {
      setLoading(false);
    }
  };

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (!ledger) await load();
  };

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="journey-display mt-2.5 flex w-full cursor-pointer items-center justify-between rounded-[9px] border border-[#dfe3ee] bg-[var(--journey-slate-tint)] px-3 py-2 text-[0.75rem] font-semibold text-[var(--journey-slate-dark)] transition-colors hover:brightness-95"
      >
        <span>₹ Billing history</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {open ? (
        <div className="mt-2.5">
          {loading ? (
            <p className="flex items-center gap-2 text-[0.75rem] text-[var(--journey-ink-soft)]">
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              Loading…
            </p>
          ) : ledger ? (
            <>
              {LEDGER_SECTIONS.map(({ key, label }) => {
                const section = ledger[key];
                const canExpand =
                  expanded !== key && section.totalCount > section.payments.length;
                return (
                  <div
                    key={key}
                    className="mb-2.5 overflow-hidden rounded-[9px] border border-[var(--journey-line)]"
                  >
                    <div className="journey-display bg-[var(--journey-plum-tint)] px-[11px] py-[7px] text-[0.6875rem] font-semibold tracking-[.6px] text-[var(--journey-plum-dark)] uppercase">
                      {label}
                    </div>
                    {section.payments.length === 0 ? (
                      <p className="px-[11px] py-2 text-[0.75rem] text-[var(--journey-ink-soft)]">
                        No payments recorded.
                      </p>
                    ) : (
                      section.payments.map((payment) => (
                        <div
                          key={payment.id}
                          className="grid grid-cols-[48px_1fr_auto_auto] items-center gap-2 border-t border-dashed border-[#efe9e1] px-[11px] py-1.5 text-[0.75rem] text-[var(--journey-ink-soft)]"
                        >
                          <span className="journey-mono text-[0.65625rem]">
                            {payment.date.slice(5)}
                          </span>
                          <span className="truncate">{payment.item}</span>
                          <span className="rounded-lg bg-[var(--journey-slate-tint)] px-1.5 py-0.5 text-[0.59375rem] font-semibold tracking-[.4px] text-[var(--journey-slate-dark)] uppercase">
                            {payment.mode}
                          </span>
                          <b className="journey-mono font-semibold text-[var(--journey-ink)]">
                            {formatAmount(payment.amount, ledger.currency)}
                          </b>
                        </div>
                      ))
                    )}
                    {canExpand ? (
                      <button
                        type="button"
                        onClick={() => load(key)}
                        className="journey-display w-full cursor-pointer border-t border-dashed border-[#efe9e1] px-[11px] py-[7px] text-left text-[0.65625rem] font-semibold text-[var(--journey-slate)] hover:underline"
                      >
                        View all payments ({section.totalCount})
                      </button>
                    ) : null}
                  </div>
                );
              })}

              {/* The page's only aggregate — no totals or subtotals anywhere else. */}
              <div className="flex items-center justify-between rounded-[9px] border border-[#ecd9a8] bg-[var(--gold-soft)] px-[11px] py-[7px] text-[0.78125rem] font-semibold text-[#6d5417]">
                <span>Pending amount</span>
                <b
                  className={`journey-mono ${
                    ledger.pendingAmount > 0
                      ? "text-[var(--journey-red)]"
                      : "text-[var(--journey-green)]"
                  }`}
                >
                  {formatAmount(ledger.pendingAmount, ledger.currency)}
                </b>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function JourneySidebar({
  patientId,
  sidebar,
  preferredChannel,
  preferredLanguage,
  totalRecords,
  lastContact,
  onOpenRelation,
}: {
  patientId: string;
  sidebar: JourneySidebarData;
  preferredChannel: string;
  preferredLanguage: string;
  totalRecords: number;
  lastContact: string | null;
  onOpenRelation: (relationPatientId: string) => void;
}) {
  const canViewDocuments = useCanViewPatientDocuments();
  // Built from what is already known rather than from a flag table: an allergy
  // and an overdue monitoring lab are both "things that change how you treat
  // this patient today", and neither is stored as a safety flag anywhere.
  const safetyFlags: Array<{
    key: string;
    tone: "red" | "gold";
    text: React.ReactNode;
  }> = [
    ...sidebar.allergies.map((allergy) => ({
      key: `allergy-${allergy}`,
      tone: "red" as const,
      text: (
        <>
          <b className="font-semibold">Allergy</b> — {allergy}
        </>
      ),
    })),
    ...sidebar.medications
      .filter((medication) => medication.safetyFlags.includes("LAB_DUE"))
      .map((medication) => ({
        key: `lab-${medication.name}`,
        tone: "gold" as const,
        text: (
          <>
            <b className="font-semibold">{medication.name}</b> —{" "}
            {medication.monitoringLabs ?? "monitoring lab"} due
            {medication.daysSinceLastLab !== null
              ? `, ${medication.daysSinceLastLab} days since last`
              : ""}
          </>
        ),
      })),
  ];

  return (
    // Pinned clear of the sticky identity bar rather than flush against it —
    // at 96px the first card sat hard under the band once the page scrolled.
    <aside className="flex flex-col gap-3.5 lg:sticky lg:top-[112px] lg:self-start">
      {/* Safety flags lead the sidebar: allergies, monitoring labs due and the
          conditions on record, in one card (user request 26-10-2026 — the
          allergies used to be a card of their own above a second, separate
          Safety flags card). An allergy is the one thing on the page a doctor
          must not miss, so the card turns red when there is one. */}
      <section
        className={`rounded-[var(--journey-radius)] border px-[18px] py-4 ${
          sidebar.allergies.length > 0
            ? "border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30"
            : "border-[var(--journey-line)] bg-card"
        }`}
      >
        <h3
          className={`journey-display mb-2.5 flex items-center gap-1.5 text-[0.65625rem] font-semibold tracking-[1.4px] uppercase ${
            sidebar.allergies.length > 0
              ? "text-red-700 dark:text-red-300"
              : "text-[var(--journey-ink-soft)]"
          }`}
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Safety flags
        </h3>
        {safetyFlags.length === 0 && sidebar.medicalHistory.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No allergies or flags recorded.
          </p>
        ) : (
          <>
            {safetyFlags.map((flag) => (
              <Flag key={flag.key} tone={flag.tone}>
                <span aria-hidden>{flag.tone === "red" ? "⛔" : "⚠"}</span>
                <span>{flag.text}</span>
              </Flag>
            ))}
            {sidebar.medicalHistory.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {sidebar.medicalHistory.map((condition) => (
                  <span
                    key={condition}
                    className="rounded-md border border-[var(--journey-line)] bg-card px-2 py-0.5 text-[0.71875rem] text-[var(--journey-ink)]"
                  >
                    {condition}
                  </span>
                ))}
              </div>
            ) : null}
          </>
        )}
      </section>

      <Card title="Latest vitals">
        {!sidebar.vitals ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No vitals recorded.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {[
              { label: "BP", value: sidebar.vitals.bp, extra: sidebar.vitals.previousBp ? `was ${sidebar.vitals.previousBp}` : null },
              { label: "Pulse", value: sidebar.vitals.pulse ? `${sidebar.vitals.pulse} bpm` : null, extra: null },
              { label: "Temp", value: sidebar.vitals.temp, extra: null },
              {
                label: "Weight",
                value: sidebar.vitals.weight ? `${sidebar.vitals.weight} kg` : null,
                // Direction against the previous visit, so a trend is visible
                // without opening the timeline.
                extra:
                  sidebar.vitals.weightDelta !== null &&
                  sidebar.vitals.weightDelta !== 0
                    ? `${sidebar.vitals.weightDelta > 0 ? "+" : ""}${sidebar.vitals.weightDelta} kg`
                    : null,
              },
              { label: "Height", value: sidebar.vitals.height ? `${sidebar.vitals.height} cm` : null, extra: null },
            ]
              .filter((row) => row.value)
              .map((row) => (
                <div
                  key={row.label}
                  className="flex items-baseline justify-between gap-2 border-b border-dashed border-[var(--journey-line)] pb-1 last:border-0"
                >
                  <span className="text-[0.75rem] text-[var(--journey-ink-soft)]">
                    {row.label}
                  </span>
                  <span className="text-[0.75rem] text-[var(--journey-ink)]">
                    {row.value}
                    {row.extra ? (
                      <span className="ml-1.5 text-[0.6875rem] text-[var(--journey-ink-soft)]">
                        {row.extra}
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
          </div>
        )}
      </Card>

      <Card title="Abnormal labs">
        {sidebar.abnormalLabs.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No out-of-range results.
          </p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {sidebar.abnormalLabs.map((result, index) => (
              <div
                key={`${result.paramName}-${index}`}
                className="flex items-baseline justify-between gap-2"
              >
                <span className="text-[0.75rem] text-[var(--journey-ink)]">
                  {result.paramName}
                </span>
                <span className="flex items-baseline gap-1.5">
                  <span className="text-[0.75rem] text-[var(--journey-ink)]">
                    {result.value}
                    {result.unit ? ` ${result.unit}` : ""}
                  </span>
                  <span
                    className={`rounded px-1 text-[0.625rem] ${
                      result.flag === "Critical"
                        ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                        : "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                    }`}
                    title={result.refRange ? `Ref ${result.refRange}` : undefined}
                  >
                    {result.flag}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Chief complaints">
        {sidebar.chiefComplaints.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            Nothing recorded.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {sidebar.chiefComplaints.map((complaint) => (
              <span
                key={complaint}
                className="rounded-md border border-[var(--journey-line)] px-2 py-0.5 text-[0.75rem] text-[var(--journey-ink)]"
              >
                {complaint}
              </span>
            ))}
          </div>
        )}
      </Card>

      <Card title="Procedures done">
        {sidebar.procedures.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No procedures on record.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {sidebar.procedures.map((procedure, index) => (
              <div
                key={`${procedure.name}-${index}`}
                className="flex items-baseline justify-between gap-2"
              >
                <span className="text-[0.75rem] text-[var(--journey-ink)]">
                  {procedure.name}
                </span>
                <span className="text-[0.6875rem] text-[var(--journey-ink-soft)]">
                  {procedure.date ? procedure.date.slice(0, 10) : "—"}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Active diagnoses">
        {sidebar.diagnoses.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No graded diagnosis on record.
          </p>
        ) : (
          sidebar.diagnoses.map((diagnosis) => {
            const graded = diagnosis.gradeTrend.filter((p) => p.grade !== null);
            const first = graded[0]?.grade;
            const last = graded[graded.length - 1]?.grade;
            return (
              <div
                key={diagnosis.name}
                className="mb-[7px] rounded-[10px] bg-[var(--journey-plum-tint)] px-[11px] py-2.5 last:mb-0"
              >
                <div className="flex items-center justify-between gap-2 text-[0.8125rem] font-semibold text-[var(--journey-plum-dark)]">
                  <span className="min-w-0 truncate">{diagnosis.name}</span>
                  <span
                    className={`shrink-0 rounded-[10px] border px-2 py-0.5 text-[0.625rem] font-semibold ${
                      TIER_STYLES[diagnosis.severityTier] ?? ""
                    }`}
                  >
                    {humanise(diagnosis.severityTier)}
                  </span>
                </div>
                {graded.length ? (
                  <div className="mt-1 flex items-center gap-[7px] text-[0.71875rem] text-[var(--journey-ink-soft)]">
                    {diagnosis.gradeScale ? <span>{diagnosis.gradeScale}</span> : null}
                    <b className="journey-mono font-semibold text-[var(--journey-ink)]">
                      {first} → {last}
                    </b>
                    {diagnosis.gradeDelta !== null ? (
                      <span className={DELTA_STYLES[gradeDeltaTone(diagnosis.gradeDelta)]}>
                        {formatGradeDelta(diagnosis.gradeDelta)}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </Card>

      <Card title="Active package">
        {sidebar.activePackage ? (
          <>
            <b className="text-[0.8125rem] font-semibold text-[var(--journey-ink)]">
              {sidebar.activePackage.packageName}
            </b>
            <div className="my-1.5 h-[7px] overflow-hidden rounded-[5px] bg-[var(--journey-slate-tint)]">
              <i
                className="block h-full rounded-[5px] bg-[linear-gradient(90deg,var(--journey-slate),var(--journey-plum))]"
                style={{
                  width: `${packageProgressPercent(
                    sidebar.activePackage.sittingsCompleted,
                    sidebar.activePackage.sittingsPurchased,
                  )}%`,
                }}
              />
            </div>
            <div className="text-[0.71875rem] text-[var(--journey-ink-soft)]">
              {sidebar.activePackage.sittingsCompleted} of{" "}
              {sidebar.activePackage.sittingsPurchased}
              {sidebar.activePackage.nextDueDate ? (
                <>
                  {" "}
                  · next due{" "}
                  <b className="font-semibold">
                    {sidebar.activePackage.nextDueDate}
                  </b>
                </>
              ) : null}{" "}
              · valid till{" "}
              <b className="font-semibold">{sidebar.activePackage.expiryDate}</b>
            </div>
          </>
        ) : (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No active package.
          </p>
        )}
      </Card>

      <Card title="Current medication">
        {sidebar.medications.length === 0 ? (
          <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
            No medications on record.
          </p>
        ) : (
          sidebar.medications.map((medication) => (
            <Kv
              key={medication.name}
              label={medication.name}
              value={medication.regimen ?? "Active"}
            />
          ))
        )}
        {/* Named rather than generic: "LFT + lipids due" tells the desk what to
            book, "monitoring lab due" only tells them that something is. */}
        {sidebar.medications
          .filter((medication) => medication.safetyFlags.includes("LAB_DUE"))
          .slice(0, 1)
          .map((medication) => (
            <Flag key={medication.name} tone="gold">
              <span aria-hidden>⚠</span>
              <span>
                <b className="font-semibold">
                  {medication.monitoringLabs
                    ? `${medication.monitoringLabs} due`
                    : "Monitoring lab due"}
                </b>
                {medication.daysSinceLastLab !== null
                  ? ` — ${medication.daysSinceLastLab} days since last`
                  : " — none on record"}
              </span>
            </Flag>
          ))}
        <DispensedByPharmacy patientId={patientId} />
      </Card>

      {/* What registration recorded, and the files attached to the record —
          the intake form, consent forms and other uploads. */}
      <Card title="Registration details">
        <JourneyRegistrationDetails
          patientId={patientId}
          family={sidebar.relations.map((relation) => ({
            id: relation.patientId,
            patientNumber: relation.uhid,
            fullName: relation.fullName,
            familyRelation: relation.relationship,
          }))}
          onOpenRelation={onOpenRelation}
        />
      </Card>

      {canViewDocuments ? (
        <Card title="Documents">
          <PatientRecordDocuments patientId={patientId} limit={5} />
        </Card>
      ) : null}

      <Card title="Communication preference">
        <Kv label="Preferred" value={humanise(preferredChannel)} />
        <Kv label="Language" value={preferredLanguage.toUpperCase()} />
      </Card>

      <Card title="Relationship">
        <Kv
          label="Total visits"
          value={
            sidebar.noShowCount > 0
              ? `${sidebar.totalVisits} · ${sidebar.noShowCount} no-show${
                  sidebar.noShowCount === 1 ? "" : "s"
                }`
              : sidebar.totalVisits
          }
        />
        <Kv label="Records on file" value={totalRecords} />
        <Kv label="Last contact" value={lastContact ?? "—"} />
        {sidebar.canViewBilling ? <BillingHistory patientId={patientId} /> : null}
      </Card>
    </aside>
  );
}
