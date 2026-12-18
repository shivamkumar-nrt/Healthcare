"use client";

import { FileText, FlaskConical, Hourglass } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { normalizeAssetUrl } from "@/lib/asset-url";
import type {
  AppointmentPatientJourneyLabOrder,
  AppointmentPatientJourneyLabTest,
} from "@/services/appointments.service";

import {
  resolveLabFlagTone,
  summarizeLabOrder,
  type LabFlagTone,
} from "../lab-reports.helpers";
import { describeDaysAgo } from "../prescription-history.helpers";
import { formatPatientSidebarDate } from "../start-consultation-patient-sidebar.helpers";
import { displayRef } from "@/lib/display-ref";

const LABEL =
  "text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500";

const FLAG_STYLE: Record<LabFlagTone, { row: string; badge: string }> = {
  normal: {
    row: "",
    badge:
      "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  },
  abnormal: {
    row: "bg-orange-50/70 dark:bg-orange-950/20",
    badge:
      "border-orange-300 bg-orange-50 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300",
  },
  critical: {
    row: "bg-red-50 dark:bg-red-950/30",
    badge:
      "border-red-300 bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300",
  },
  unset: { row: "", badge: "border-gray-200 text-gray-500 dark:border-zinc-700" },
};

const STATUS_STYLE: Record<string, string> = {
  pending: "border-gray-300 text-gray-600 dark:border-zinc-700 dark:text-zinc-400",
  "sample collected":
    "border-sky-200 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  processing: "border-sky-200 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  completed:
    "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  "report ready":
    "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  "report sent":
    "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  delivered:
    "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  cancelled: "border-red-200 text-red-600 dark:border-red-900 dark:text-red-400",
};

const shortDate = (value: string | null | undefined) =>
  value ? formatPatientSidebarDate(String(value).slice(0, 10)) : null;

const dateTime = (value: string | null | undefined) =>
  value
    ? new Date(value).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

function TestResults({ test }: { test: AppointmentPatientJourneyLabTest }) {
  const results = test.results ?? [];
  const outside = test.source === "EXTERNAL";
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {test.testName}
          {test.shortName && test.shortName !== test.testName ? (
            <span className="ml-1 font-normal text-gray-400 dark:text-zinc-500">
              ({test.shortName})
            </span>
          ) : null}
        </p>
        {test.verifiedAt ? (
          <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">
            Verified {shortDate(test.verifiedAt)}
          </span>
        ) : null}
      </div>
      {outside ? (
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[0.6875rem] text-violet-700 dark:text-violet-300">
          <span>
            Outside test{test.externalLabName ? ` · ${test.externalLabName}` : ""}
            {test.externalReportUrl ? "" : " · awaiting report"}
            {!test.verifiedAt && results.length ? " · AI-read, not yet verified" : ""}
          </span>
          {test.externalReportUrl ? (
            <a
              href={normalizeAssetUrl(test.externalReportUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--brand-primary)] hover:underline"
            >
              View report
            </a>
          ) : null}
        </p>
      ) : null}
      {results.length ? (
        <LabResultsTable results={results} />
      ) : (
        <p className="mt-1 flex items-center gap-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          <Hourglass className="h-3 w-3" aria-hidden="true" />
          Awaiting results · {test.status}
        </p>
      )}
    </div>
  );
}

/**
 * Results as a table — parameter, result with unit, reference range, flag —
 * the same for the clinic's own tests and an outside lab's report.
 */
export function LabResultsTable({
  results,
}: {
  results: Array<{
    paramName: string;
    value: string;
    unit?: string | null;
    refRange?: string | null;
    flag?: string | null;
  }>;
}) {
  return (
        <div className="mt-1 overflow-hidden rounded-md border border-gray-200 dark:border-zinc-800">
          <table className="w-full text-[0.6875rem]">
            <thead className="bg-gray-50 text-left text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-2 py-1 font-normal">Parameter</th>
                <th className="px-2 py-1 font-normal">Result</th>
                <th className="px-2 py-1 font-normal">Reference</th>
                <th className="px-2 py-1 text-right font-normal">Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
              {results.map((result, index) => {
                const tone = resolveLabFlagTone(result.flag);
                return (
                  <tr
                    key={`${result.paramName}-${index}`}
                    className={FLAG_STYLE[tone].row}
                  >
                    <td className="px-2 py-1 text-gray-700 dark:text-zinc-300">
                      {result.paramName}
                    </td>
                    <td
                      className="px-2 py-1 tabular-nums text-gray-900 dark:text-white"
                      style={{ fontWeight: tone === "normal" ? 400 : 600 }}
                    >
                      {result.value || "—"}
                      {result.unit ? (
                        <span className="ml-0.5 font-normal text-gray-400 dark:text-zinc-500">
                          {result.unit}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-2 py-1 tabular-nums text-gray-500 dark:text-zinc-400">
                      {result.refRange || "—"}
                    </td>
                    <td className="px-2 py-1 text-right">
                      {result.flag ? (
                        <Badge
                          variant="outline"
                          className={`px-1.5 py-0 text-[0.625rem] font-normal ${FLAG_STYLE[tone].badge}`}
                        >
                          {result.flag}
                        </Badge>
                      ) : (
                        <span className="text-gray-300 dark:text-zinc-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
  );
}

function OrderHeader({ order }: { order: AppointmentPatientJourneyLabOrder }) {
  const overview = summarizeLabOrder(order);
  const ago = describeDaysAgo(String(order.orderDate ?? "").slice(0, 10));
  const statusKey = String(order.status ?? "").toLowerCase();
  return (
    <div className="min-w-0 flex-1">
      <p className="flex items-baseline gap-2 text-sm text-gray-900 dark:text-white">
        <span style={{ fontWeight: 600 }}>{shortDate(order.orderDate)}</span>
        {ago ? (
          <span className="text-[0.6875rem] font-normal text-gray-400 dark:text-zinc-500">
            {ago}
          </span>
        ) : null}
        <span className="text-[0.6875rem] font-normal text-gray-400 dark:text-zinc-500">
          {displayRef(order.id)}
        </span>
      </p>
      <p className="mt-0.5 truncate text-[0.6875rem] font-normal text-gray-600 dark:text-zinc-300">
        {overview.testNames.join(", ") || "No tests on this order"}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        <Badge
          variant="outline"
          className={`px-1.5 py-0 text-[0.625rem] font-normal ${STATUS_STYLE[statusKey] ?? ""}`}
        >
          {order.status}
        </Badge>
        {overview.criticalCount ? (
          <Badge
            variant="outline"
            className={`px-1.5 py-0 text-[0.625rem] font-normal ${FLAG_STYLE.critical.badge}`}
          >
            {overview.criticalCount} critical
          </Badge>
        ) : null}
        {overview.abnormalCount - overview.criticalCount > 0 ? (
          <Badge
            variant="outline"
            className={`px-1.5 py-0 text-[0.625rem] font-normal ${FLAG_STYLE.abnormal.badge}`}
          >
            {overview.abnormalCount - overview.criticalCount} out of range
          </Badge>
        ) : null}
        {overview.resultCount && !overview.abnormalCount ? (
          <Badge
            variant="outline"
            className={`px-1.5 py-0 text-[0.625rem] font-normal ${FLAG_STYLE.normal.badge}`}
          >
            All in range
          </Badge>
        ) : null}
        {overview.hasReportFile ? (
          <span className="flex items-center gap-0.5 text-[0.625rem] font-normal text-[var(--brand-primary)]">
            <FileText className="h-3 w-3" aria-hidden="true" />
            Report
          </span>
        ) : null}
      </div>
    </div>
  );
}

function OrderDetails({ order }: { order: AppointmentPatientJourneyLabOrder }) {
  const facts = [
    order.doctorName ? ["Ordered by", order.doctorName] : null,
    order.priority && order.priority !== "Routine"
      ? ["Priority", order.priority]
      : null,
    order.sampleId ? ["Sample", order.sampleId] : null,
    order.sampleCollectedDate
      ? ["Collected", shortDate(order.sampleCollectedDate)]
      : null,
    order.reportReadyAt ? ["Report ready", dateTime(order.reportReadyAt)] : null,
    order.verifiedBy ? ["Verified by", order.verifiedBy] : null,
  ].filter(Boolean) as [string, string][];
  const reportUrl = order.reportFile?.url
    ? normalizeAssetUrl(order.reportFile.url)
    : "";

  return (
    <div className="space-y-3">
      {reportUrl ? (
        <a
          href={reportUrl}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-2 rounded-md border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 px-2.5 py-2 text-xs text-[var(--brand-primary)] transition-colors hover:bg-[var(--brand-primary)]/10"
        >
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block truncate" style={{ fontWeight: 600 }}>
              {order.reportFile?.name}
            </span>
            <span className="block text-[0.625rem] text-gray-500 dark:text-zinc-400">
              Report from the lab
              {order.reportFile?.uploadedAt
                ? ` · uploaded ${dateTime(order.reportFile.uploadedAt)}`
                : ""}{" "}
              · opens in a new tab
            </span>
          </span>
        </a>
      ) : null}

      {facts.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[0.6875rem]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-gray-400 dark:text-zinc-500">{label}</dt>
              <dd className="text-gray-700 dark:text-zinc-300">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {(order.tests ?? []).map((test, index) => (
        <TestResults key={`${test.testName}-${index}`} test={test} />
      ))}

      {/* The doctor's Lab Instructions, then what the lab observed
          (27-10-2026; were "Clinical notes" and "Lab notes"). */}
      {order.labInstructions ? (
        <div>
          <p className={LABEL}>Lab Instructions</p>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
            {order.labInstructions}
          </p>
        </div>
      ) : null}
      {order.labObservations ? (
        <div>
          <p className={LABEL}>Lab Observations</p>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
            {order.labObservations}
          </p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The patient's lab reports, one fold per order, newest first.
 *
 * The latest order opens on its own; each fold says before it is opened what
 * was tested, how many results are out of range and whether the lab's report
 * file is attached. Inside, every result sits in a table with its unit,
 * reference range and flag, and the report itself opens from a link.
 */
export function LabReportsHistory({
  orders,
}: {
  orders: AppointmentPatientJourneyLabOrder[];
}) {
  const unique = orders.filter(
    (order, index, all) => all.findIndex((other) => other.id === order.id) === index,
  );
  if (!unique.length) return null;

  return (
    <Accordion
      type="multiple"
      defaultValue={[unique[0].id]}
      className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
    >
      {unique.map((order) => (
        <AccordionItem
          key={order.id}
          value={order.id}
          className="border-gray-200 dark:border-zinc-800"
        >
          <AccordionTrigger className="items-center gap-3 rounded-none px-3 py-2.5 hover:bg-gray-50 hover:no-underline dark:hover:bg-zinc-900/50 [&>svg]:translate-y-0">
            <FlaskConical
              className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500"
              aria-hidden="true"
            />
            <OrderHeader order={order} />
          </AccordionTrigger>
          <AccordionContent className="px-3 pt-1 pb-3">
            <OrderDetails order={order} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
