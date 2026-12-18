"use client";

import { useImperativeHandle, useMemo, useState, type RefObject } from "react";
import {
  ChevronDown,
  FileText,
  FlaskConical,

  IndianRupee,
  MessageCircle,
  Sparkles,
  Stethoscope,
  Tablets,
} from "lucide-react";
import type {
  JourneyCounts,
  JourneyEscalation,
  JourneyRecord,
  JourneyRecordCategory,
} from "@/services/patient-journey.service";
import {
  CATEGORY_LABELS,
  consultNoteSections,
  journeyLabReportUrl,
  filterRecords,
  formatGradeDelta,
  formatRecordDate,
  formatRecordTime,
  groupRecordsByYear,
  humanise,
  initialExpandedYears,
  parseStatusMarker,
  PAYMENT_STATE_LABELS,
  paymentStateOf,
  REGISTER_FILTERS,
  statusMarkerTone,
  type PaymentState,
  type RegisterFilter,
} from "./journey.helpers";

const CATEGORY_STYLES: Record<JourneyRecordCategory, string> = {
  CONSULT: "bg-[var(--journey-plum-tint)] text-[var(--journey-plum-dark)]",
  PRESCRIPTION: "bg-[var(--journey-green-tint)] text-[var(--journey-green)]",
  PROCEDURE: "bg-[#efeaf8] text-[#5c4d91]",
  COMMUNICATION:
    "bg-[var(--journey-slate-tint)] text-[var(--journey-slate-dark)]",
  LAB: "bg-[#e6f2f2] text-[#2f7070]",
  PAYMENT: "bg-[var(--gold-soft)] text-[#82621c]",
};

const CATEGORY_ICONS: Record<
  JourneyRecordCategory,
  React.ComponentType<{ className?: string }>
> = {
  CONSULT: Stethoscope,
  PRESCRIPTION: Tablets,
  PROCEDURE: Sparkles,
  COMMUNICATION: MessageCircle,
  LAB: FlaskConical,
  PAYMENT: IndianRupee,
};

const TONE_STYLES: Record<string, string> = {
  good: "text-[var(--journey-green)]",
  warn: "text-[var(--journey-red)]",
  gold: "text-[#a07d24]",
  muted: "text-[var(--journey-ink-soft)]",
};

/**
 * A Payments row's pill and amount, by where the money stands (07-12-2026):
 * received green, pending yellow, failed red, overdue deep orange.
 */
const PAYMENT_STATE_PILL: Record<PaymentState, string> = {
  received:
    "bg-[var(--journey-green-tint)] text-[var(--journey-green)] dark:text-[var(--journey-green)]",
  pending:
    "bg-yellow-100 text-yellow-800 dark:bg-yellow-500/20 dark:text-yellow-300",
  failed: "bg-[var(--journey-red-tint)] text-[var(--journey-red)]",
  overdue:
    "bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300",
};

const PAYMENT_STATE_AMOUNT: Record<PaymentState, string> = {
  received: "text-[var(--journey-green)]",
  pending: "text-yellow-700 dark:text-yellow-400",
  failed: "text-[var(--journey-red)]",
  overdue: "text-orange-700 dark:text-orange-400",
};

const PILL_STYLES: Record<string, string> = {
  grade:
    "journey-mono bg-[var(--journey-plum-tint)] text-[var(--journey-plum-dark)] text-[0.625rem]",
  delta:
    "bg-[var(--journey-green-tint)] text-[var(--journey-green)] font-semibold",
  rx: "bg-[var(--journey-slate-tint)] text-[var(--journey-slate-dark)]",
  warn: "bg-[var(--journey-red-tint)] text-[#9a3c42]",
  gold: "bg-[var(--gold-soft)] text-[#82621c]",
  dir: "bg-[#f0f0f2] text-[var(--journey-ink-soft)]",
  read: "bg-[var(--journey-green-tint)] text-[var(--journey-green)]",
};

function Pill({
  variant,
  children,
}: {
  variant: keyof typeof PILL_STYLES;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`mt-0.5 mr-[3px] mb-0.5 inline-flex items-center gap-1.5 rounded-xl px-2.5 py-[3px] text-[0.65625rem] font-medium ${PILL_STYLES[variant]}`}
    >
      {children}
    </span>
  );
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** Labelled lines, e.g. "Symptoms — Acne marks (…)", one per section. */
function NoteSections({
  sections,
}: {
  sections: Array<{ label: string; text: string }>;
}) {
  if (sections.length === 0) {
    return null;
  }
  return (
    <dl className="mt-1.5 grid grid-cols-[minmax(0,9rem)_1fr] gap-x-3 gap-y-1">
      {sections.map((section, index) => (
        <div key={`${section.label}-${index}`} className="contents">
          <dt className="text-[0.6875rem] font-semibold uppercase tracking-wide text-[var(--journey-ink-soft)] pt-[1px]">
            {section.label}
          </dt>
          <dd className="whitespace-pre-line text-[var(--journey-ink)]">
            {section.text}
          </dd>
        </div>
      ))}
    </dl>
  );
}

interface JourneyLabTestResult {
  testName: string;
  status?: string | null;
  values?: Array<{
    paramName: string;
    value: string;
    unit?: string | null;
    refRange?: string | null;
    flag?: string | null;
  }>;
}

const FLAG_STYLES: Record<string, string> = {
  High: "text-[#b45309] font-semibold",
  Low: "text-[#1d4ed8] font-semibold",
  Critical: "text-[var(--journey-red)] font-semibold",
};

/** Each test's values, flagged as on the printed report. */
function LabResults({ tests }: { tests: JourneyLabTestResult[] }) {
  const withValues = tests.filter((test) => (test.values ?? []).length > 0);
  if (withValues.length === 0) {
    return null;
  }
  return (
    <div className="mt-2 flex flex-col gap-2">
      {withValues.map((test, testIndex) => (
        <div
          key={`${test.testName}-${testIndex}`}
          className="overflow-x-auto rounded-md border border-[var(--journey-line)] bg-white"
        >
          <p className="border-b border-[var(--journey-line)] bg-[#e6f2f2] px-2.5 py-1 text-[0.71875rem] font-semibold text-[#2f7070]">
            {test.testName}
          </p>
          <table className="w-full text-[0.71875rem]">
            <thead>
              <tr className="text-left text-[0.625rem] uppercase tracking-wide text-[var(--journey-ink-soft)]">
                <th className="px-2.5 py-1 font-semibold">Parameter</th>
                <th className="px-2.5 py-1 font-semibold">Result</th>
                <th className="px-2.5 py-1 font-semibold">Unit</th>
                <th className="px-2.5 py-1 font-semibold">Reference</th>
                <th className="px-2.5 py-1 text-right font-semibold">Flag</th>
              </tr>
            </thead>
            <tbody>
              {(test.values ?? []).map((value, index) => {
                const flag =
                  value.flag && value.flag !== "Normal" ? value.flag : null;
                return (
                  <tr
                    key={`${value.paramName}-${index}`}
                    className={`border-t border-[var(--journey-line)] ${
                      flag === "Critical" ? "bg-[var(--journey-red-tint)]" : ""
                    }`}
                  >
                    <td className="px-2.5 py-1">{value.paramName}</td>
                    <td
                      className={`px-2.5 py-1 journey-mono ${
                        flag ? (FLAG_STYLES[flag] ?? "font-semibold") : ""
                      }`}
                    >
                      {value.value}
                    </td>
                    <td className="px-2.5 py-1 text-[var(--journey-ink-soft)]">
                      {value.unit ?? ""}
                    </td>
                    <td className="px-2.5 py-1 text-[var(--journey-ink-soft)]">
                      {value.refRange ?? ""}
                    </td>
                    <td
                      className={`px-2.5 py-1 text-right ${
                        flag ? (FLAG_STYLES[flag] ?? "") : ""
                      }`}
                    >
                      {flag ?? ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}

/** The expanded body. Shaped per category, since each carries different data. */
function RecordDetail({ record }: { record: JourneyRecord }) {
  const detail = record.detail ?? {};

  if (record.category === "CONSULT") {
    const medications = asArray<Record<string, unknown>>(detail.medications);
    const diagnosis = asArray<string>(detail.diagnosis);
    const marker = parseStatusMarker(record.statusMarker);
    return (
      <>
        {diagnosis.map((name) => (
          <Pill key={name} variant="grade">
            {name}
          </Pill>
        ))}
        {marker?.kind === "grade" ? (
          <Pill variant="delta">{formatGradeDelta(marker.delta)} vs last</Pill>
        ) : null}
        <div className="mt-1">
          {[asString(detail.doctorName), asString(detail.departmentName)]
            .filter(Boolean)
            .join(" · ")}
          {asString(detail.status)
            ? ` · ${humanise(String(detail.status))}`
            : null}
        </div>
        <NoteSections
          sections={[
            ...(asString(detail.reason)
              ? [{ label: "Visit reason", text: String(detail.reason) }]
              : []),
            ...consultNoteSections(asString(detail.notes)),
          ]}
        />
        {medications.length ? (
          <div className="mt-1">
            {medications.map((medication, index) => (
              <Pill key={`${String(medication.medication)}-${index}`} variant="rx">
                {[
                  medication.medication,
                  medication.dosage,
                  medication.frequency,
                  medication.duration,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Pill>
            ))}
          </div>
        ) : null}
        {asString(detail.followUpDate) ? (
          <div className="mt-1">
            Follow-up {String(detail.followUpDate)}
          </div>
        ) : null}
      </>
    );
  }

  if (record.category === "PRESCRIPTION") {
    const medications = asArray<Record<string, unknown>>(detail.medications);
    const diagnosis = asArray<string>(detail.diagnosis);
    const precautions = asArray<string>(detail.precautions);
    const redFlags = asArray<string>(detail.redFlags);
    return (
      <>
        {diagnosis.map((name) => (
          <Pill key={name} variant="grade">
            {name}
          </Pill>
        ))}
        <div className="mt-1">
          {[asString(detail.doctorName), asString(detail.departmentName)]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {/* One line per medicine, in the order it was prescribed — the whole
            sheet, not the summary the consult row already carries. */}
        {medications.length ? (
          <ol className="mt-2 border-l border-[var(--journey-line)] pl-3">
            {medications.map((medication, index) => {
              const dose = [
                medication.dosage,
                medication.frequency,
                medication.route,
                medication.duration,
              ].filter(Boolean);
              return (
                <li
                  key={`${String(medication.medication)}-${index}`}
                  className="text-[0.75rem]"
                >
                  <b className="font-semibold text-[var(--journey-ink)]">
                    {String(medication.medication ?? "Medicine")}
                  </b>
                  {dose.length ? (
                    <span className="text-[var(--journey-ink-soft)]">
                      {" "}
                      — {dose.join(" · ")}
                    </span>
                  ) : null}
                  {asString(medication.instructions) ? (
                    <div className="text-[var(--journey-ink-soft)]">
                      {String(medication.instructions)}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        ) : (
          <div className="mt-1">No medicines on this prescription.</div>
        )}
        {asString(detail.generalInstructions) ? (
          <div className="mt-1.5">
            <b className="font-semibold text-[var(--journey-ink)]">
              General instructions
            </b>{" "}
            — {String(detail.generalInstructions)}
          </div>
        ) : null}
        {asString(detail.advice) ? (
          <div className="mt-1">
            <b className="font-semibold text-[var(--journey-ink)]">Advice</b> —{" "}
            {String(detail.advice)}
          </div>
        ) : null}
        {precautions.length ? (
          <Pill variant="gold">Precautions: {precautions.join(", ")}</Pill>
        ) : null}
        {redFlags.length ? (
          <Pill variant="warn">Red flags: {redFlags.join(", ")}</Pill>
        ) : null}
        {asString(detail.followUpDate) ? (
          <div className="mt-1">Follow-up {String(detail.followUpDate)}</div>
        ) : null}
      </>
    );
  }

  if (record.category === "COMMUNICATION") {
    const escalations = asArray<JourneyEscalation>(detail.escalations);
    const keywords = asArray<string>(detail.complicationKeywords);
    const outbound = detail.direction === "OUTBOUND";
    return (
      <>
        <Pill variant="dir">
          {humanise(String(detail.channel ?? ""))} ·{" "}
          {humanise(String(detail.direction ?? ""))}
        </Pill>
        <Pill variant={detail.deliveryStatus === "READ" ? "read" : "dir"}>
          {humanise(String(detail.deliveryStatus ?? ""))}
        </Pill>
        {asString(detail.conversionTag) ? (
          <Pill variant="gold">{String(detail.conversionTag)}</Pill>
        ) : null}
        {keywords.length ? (
          <Pill variant="warn">Flagged: {keywords.join(", ")}</Pill>
        ) : null}
        {asString(detail.staffName) ? (
          <div className="mt-1">Handled by {String(detail.staffName)}</div>
        ) : null}
        {asString(detail.body) ? (
          <div className="mt-2 flex flex-col border-t border-dashed border-[var(--journey-line)] pt-1.5">
            <div
              className={`my-1.5 max-w-[80%] rounded-xl px-3 py-[7px] text-[0.75rem] leading-[1.55] ${
                outbound
                  ? "ml-auto rounded-br-[4px] bg-[var(--journey-slate-tint)]"
                  : "rounded-bl-[4px] bg-[var(--journey-canvas-deep)]"
              }`}
            >
              {String(detail.body)}
            </div>
          </div>
        ) : null}
        {escalations.length ? (
          <ol className="mt-2 border-l border-[var(--journey-line)] pl-3">
            {escalations.map((escalation) => (
              <li key={escalation.step} className="text-[0.75rem]">
                <b className="font-semibold text-[var(--journey-ink)]">
                  {humanise(escalation.stage)}
                </b>
                {escalation.actorName ? ` — ${escalation.actorName}` : null}
                {escalation.note ? (
                  <div className="text-[var(--journey-ink-soft)]">
                    {escalation.note}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        ) : null}
      </>
    );
  }

  if (record.category === "LAB") {
    const tests = asArray<string>(detail.tests);
    const reportUrl = journeyLabReportUrl(record);
    return (
      <>
        {tests.map((test) => (
          <Pill key={test} variant="grade">
            {test}
          </Pill>
        ))}
        <div className="mt-1">
          {humanise(String(detail.status ?? ""))}
          {asString(detail.priority)
            ? ` · ${humanise(String(detail.priority))}`
            : null}
          {asString(detail.completedDate)
            ? ` · completed ${String(detail.completedDate)}`
            : null}
        </div>
        <NoteSections
          sections={consultNoteSections(asString(detail.clinicalNotes))}
        />
        <LabResults
          tests={asArray<JourneyLabTestResult>(detail.results)}
        />
        {reportUrl ? (
          <a
            href={reportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-[var(--journey-line)] bg-white px-2.5 py-1 text-[0.71875rem] font-semibold text-[#2f7070] hover:bg-[#e6f2f2]"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden />
            {asString(detail.reportFileName) ? "View uploaded report" : "View report"}
          </a>
        ) : null}
      </>
    );
  }

  if (record.category === "PROCEDURE") {
    const areas = asArray<string>(detail.areaTreated);
    return (
      <>
        {areas.map((area) => (
          <Pill key={area} variant="grade">
            {area}
          </Pill>
        ))}
        <div className="mt-1">{humanise(String(detail.status ?? ""))}</div>
        {asString(detail.preNotes) ? <div>{String(detail.preNotes)}</div> : null}
        {asString(detail.postNotes) ? (
          <div>{String(detail.postNotes)}</div>
        ) : null}
        {asString(detail.followUpPlan) ? (
          <div>Follow-up: {String(detail.followUpPlan)}</div>
        ) : null}
      </>
    );
  }

  const items = asArray<Record<string, unknown>>(detail.items);
  const paymentState = paymentStateOf(record);
  const dueDate = asString(detail.dueDate);
  return (
    <>
      {paymentState === "pending" || paymentState === "overdue" ? (
        <span className="font-semibold">
          {paymentState === "overdue" ? "Overdue" : "Due"}
          {dueDate
            ? `${paymentState === "overdue" ? " since" : " by"} ${formatRecordDate(dueDate.slice(0, 10))}`
            : ""}
          {" · "}
        </span>
      ) : null}
      <span className="journey-mono">
        {new Intl.NumberFormat("en-IN", {
          style: "currency",
          currency: String(detail.currency ?? "INR"),
          maximumFractionDigits: 0,
        }).format(Number(detail.amount ?? 0))}
      </span>
      {asString(detail.method) ? ` · ${String(detail.method)}` : null}
      {asString(detail.invoiceNumber) ? (
        <>
          {" · invoice "}
          <span className="journey-mono">{String(detail.invoiceNumber)}</span>
        </>
      ) : null}
      {/* The note typed at Collect payment (07-12-2026). */}
      {asString(detail.note) ? (
        <div className="mt-0.5 whitespace-pre-wrap break-words italic">
          {String(detail.note)}
        </div>
      ) : null}
      {items.length ? (
        <div className="mt-1">
          {items.map((item, index) => (
            <Pill key={`${String(item.description)}-${index}`} variant="gold">
              {String(item.description)}
            </Pill>
          ))}
        </div>
      ) : null}
    </>
  );
}

function StatusMarkerText({
  marker,
  paymentState,
}: {
  marker: string | null;
  paymentState: PaymentState | null;
}) {
  const parsed = parseStatusMarker(marker);
  if (!parsed) {
    return null;
  }
  const tone = paymentState
    ? PAYMENT_STATE_AMOUNT[paymentState]
    : TONE_STYLES[statusMarkerTone(parsed)];

  const label =
    parsed.kind === "grade"
      ? `Grade ${formatGradeDelta(parsed.delta)}`
      : parsed.kind === "amount"
        ? new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 0,
          }).format(parsed.amount)
        : parsed.kind === "read"
          ? "✓✓ Read"
          : parsed.kind === "escalated"
            ? "⚠ Escalated"
            : parsed.text;

  return (
    <span className={`text-[0.65625rem] font-semibold whitespace-nowrap ${tone}`}>
      {label}
    </span>
  );
}

/** What the AI history drives on the register when a point is tapped. */
export interface JourneyRegisterHandle {
  focusRecord: (recordId: string) => void;
}

export function JourneyRegister({
  records,
  counts,
  handleRef,
}: {
  records: JourneyRecord[];
  counts: JourneyCounts;
  /** Lets the AI history reveal and open the record a point is anchored to. */
  handleRef: RefObject<JourneyRegisterHandle | null>;
}) {
  const [filter, setFilter] = useState<RegisterFilter>("ALL");
  const [expandedRecords, setExpandedRecords] = useState<Set<string>>(
    () => new Set(),
  );

  const groups = useMemo(
    () => groupRecordsByYear(filterRecords(records, filter)),
    [records, filter],
  );

  const [expandedYears, setExpandedYears] = useState<Set<string>>(() =>
    initialExpandedYears(groupRecordsByYear(records)),
  );

  // Deep-link from the AI history. Exposed imperatively rather than driven by a
  // prop-plus-effect: this is a one-shot response to a click, not state the
  // register needs to stay in sync with.
  useImperativeHandle(
    handleRef,
    () => ({
      focusRecord: (recordId: string) => {
        const target = records.find((record) => record.id === recordId);
        if (!target) {
          return;
        }
        const year = /^\d{4}/.test(target.date)
          ? target.date.slice(0, 4)
          : "Undated";

        setFilter("ALL");
        setExpandedYears((current) => new Set(current).add(year));
        setExpandedRecords((current) => new Set(current).add(recordId));

        // Wait for the row to exist before scrolling to it.
        requestAnimationFrame(() => {
          document
            .getElementById(`journey-record-${recordId}`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      },
    }),
    [records],
  );

  const toggleRecord = (id: string) => {
    setExpandedRecords((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleYear = (year: string) => {
    setExpandedYears((current) => {
      const next = new Set(current);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      return next;
    });
  };

  return (
    <section>
      <div className="sticky top-[88px] z-40 mb-3 flex flex-wrap gap-[7px] bg-[var(--journey-canvas)] py-1.5">
        {REGISTER_FILTERS.map((chip) => {
          const active = filter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(chip.key)}
              className={`journey-display cursor-pointer rounded-[20px] border-[1.5px] px-3.5 py-1.5 text-[0.71875rem] font-medium transition-colors ${
                active
                  ? "border-[var(--journey-plum)] bg-[var(--journey-plum)] text-white"
                  : "border-[var(--journey-line)] bg-card text-[var(--journey-ink-soft)] hover:border-[var(--journey-plum)]"
              }`}
            >
              {chip.label}
              <span className="ml-1 text-[0.625rem] opacity-70">
                {counts[chip.countKey]}
              </span>
            </button>
          );
        })}
      </div>

      {groups.length === 0 ? (
        <p className="rounded-[var(--journey-radius)] border border-dashed border-[var(--journey-line)] p-6 text-center text-[0.8125rem] text-[var(--journey-ink-soft)]">
          No records in this filter.
        </p>
      ) : (
        <div className="overflow-hidden rounded-[var(--journey-radius)] border border-[var(--journey-line)] bg-card">
          {groups.map((group) => {
            const yearOpen = expandedYears.has(group.year);
            return (
              <div key={group.year}>
                <button
                  type="button"
                  onClick={() => toggleYear(group.year)}
                  aria-expanded={yearOpen}
                  className="journey-display flex w-full cursor-pointer items-center gap-2.5 border-t border-[var(--journey-line)] bg-[var(--journey-canvas-deep)] px-[18px] py-2.5 text-left text-[0.75rem] font-semibold tracking-[1.3px] text-[var(--journey-slate-dark)] first:border-t-0"
                >
                  {group.year}
                  <span className="text-[0.6875rem] font-normal tracking-[.3px] text-[var(--journey-ink-soft)]">
                    · {group.records.length} record
                    {group.records.length === 1 ? "" : "s"}
                  </span>
                  <ChevronDown
                    className={`ml-auto h-3.5 w-3.5 text-[var(--journey-ink-soft)] transition-transform ${
                      yearOpen ? "" : "-rotate-90"
                    }`}
                    aria-hidden
                  />
                </button>

                {yearOpen ? (
                  <ul>
                    {group.records.map((record) => {
                      const open = expandedRecords.has(record.id);
                      const Icon = CATEGORY_ICONS[record.category];
                      const paymentState = paymentStateOf(record);
                      return (
                        <li
                          key={record.id}
                          id={`journey-record-${record.id}`}
                          className="scroll-mt-32 border-t border-[#f0ebe3]"
                        >
                          <button
                            type="button"
                            onClick={() => toggleRecord(record.id)}
                            aria-expanded={open}
                            className={`grid w-full cursor-pointer grid-cols-[74px_1fr_auto_22px] items-center gap-2.5 px-[18px] py-2.5 text-left text-[0.8125rem] transition-colors sm:grid-cols-[88px_136px_1fr_auto_22px] ${
                              open
                                ? "bg-[var(--journey-plum-tint)]"
                                : "hover:bg-[#fbf8f3] dark:hover:bg-accent/40"
                            }`}
                          >
                            {/* Date and time: the register runs newest first
                                by both (27-10-2026). */}
                            <span className="journey-mono flex flex-col text-[0.71875rem] leading-tight text-[var(--journey-ink-soft)]">
                              <span>{formatRecordDate(record.date)}</span>
                              {record.time ? (
                                <span className="text-[0.65625rem] opacity-80">
                                  {formatRecordTime(record.time)}
                                </span>
                              ) : null}
                            </span>
                            <span
                              className={`journey-display hidden max-w-full items-center gap-1.5 justify-self-start overflow-hidden rounded-[11px] px-2.5 py-[3px] text-[0.65625rem] font-semibold whitespace-nowrap sm:inline-flex ${
                                paymentState
                                  ? PAYMENT_STATE_PILL[paymentState]
                                  : CATEGORY_STYLES[record.category]
                              }`}
                            >
                              <Icon className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {paymentState
                                  ? PAYMENT_STATE_LABELS[paymentState]
                                  : CATEGORY_LABELS[record.category]}
                              </span>
                            </span>
                            <span className="min-w-0 truncate font-medium text-[var(--journey-ink)]">
                              {record.title}
                            </span>
                            <StatusMarkerText
                              marker={record.statusMarker}
                              paymentState={paymentState}
                            />
                            <ChevronDown
                              className={`h-3.5 w-3.5 justify-self-center text-[var(--journey-ink-soft)] transition-transform ${
                                open ? "rotate-180" : ""
                              }`}
                              aria-hidden
                            />
                          </button>

                          {open ? (
                            <div className="bg-[#fdfbf8] px-[18px] pt-1 pb-[15px] text-[0.8125rem] leading-[1.6] text-[#544e5e] sm:pl-[116px] dark:bg-accent/30 dark:text-foreground">
                              <RecordDetail record={record} />
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
