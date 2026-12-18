"use client";

import { ExternalLink, Receipt, Syringe } from "lucide-react";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import type {
  AppointmentPatientJourneyInvoice,
  AppointmentPatientJourneyProcedure,
} from "@/services/appointments.service";

import {
  formatMoney,
  humanizeServiceType,
  resolveInvoiceState,
  resolveSittingTone,
  type HistoryTone,
} from "../procedure-invoice-history.helpers";
import { describeDaysAgo } from "../prescription-history.helpers";
import {
  formatPatientSidebarDate,
  formatPatientSidebarTimeRange,
} from "../start-consultation-patient-sidebar.helpers";

const LABEL =
  "text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500";

const TONE_BADGE: Record<HistoryTone, string> = {
  done: "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  upcoming: "border-sky-200 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  dropped: "border-gray-300 text-gray-500 line-through decoration-gray-400/60 dark:border-zinc-700 dark:text-zinc-400",
  attention:
    "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  neutral: "border-gray-200 text-gray-600 dark:border-zinc-700 dark:text-zinc-300",
};

const ACCORDION =
  "overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black";
const TRIGGER =
  "min-w-0 items-center gap-3 rounded-none px-3 py-2.5 hover:bg-gray-50 hover:no-underline dark:hover:bg-zinc-900/50 [&>svg]:translate-y-0";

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

function HeaderDate({ date }: { date: string | null | undefined }) {
  const day = date ? String(date).slice(0, 10) : null;
  const ago = describeDaysAgo(day);
  return (
    <p className="flex items-baseline gap-2 text-sm text-gray-900 dark:text-white">
      <span style={{ fontWeight: 600 }}>{shortDate(day) ?? "Date not recorded"}</span>
      {ago ? (
        <span className="text-[0.6875rem] font-normal text-gray-400 dark:text-zinc-500">
          {ago}
        </span>
      ) : null}
    </p>
  );
}

function Facts({ facts }: { facts: [string, string | null | undefined][] }) {
  const shown = facts.filter(([, value]) => value) as [string, string][];
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[0.6875rem]">
      {shown.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-gray-400 dark:text-zinc-500">{label}</dt>
          <dd className="text-gray-700 dark:text-zinc-300">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Note({
  label,
  text,
  tone = "",
}: {
  label: string;
  text: string | null | undefined;
  tone?: string;
}) {
  if (!text?.trim()) return null;
  return (
    <div>
      <p className={`${LABEL} ${tone}`}>{label}</p>
      <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
        {text}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Procedures
// ---------------------------------------------------------------------------

function sittingStatus(procedure: AppointmentPatientJourneyProcedure) {
  return procedure.status ?? procedure.scheduledCases?.[0]?.status ?? "";
}

/**
 * Every procedure sitting the patient has had or has booked, one fold each,
 * newest first. Each says what the procedure is — its category and the
 * catalogue's description — where and with whom, consent and anaesthesia,
 * and what was recorded afterwards: outcome, complications, post-op notes.
 */
export function ProceduresHistory({
  procedures,
}: {
  procedures: AppointmentPatientJourneyProcedure[];
}) {
  const unique = procedures.filter(
    (item, index, all) => all.findIndex((other) => other.id === item.id) === index,
  );
  if (!unique.length) return null;

  return (
    <Accordion type="multiple" defaultValue={[unique[0].id]} className={ACCORDION}>
      {unique.map((procedure) => {
        const status = sittingStatus(procedure);
        const tone = resolveSittingTone(status);
        const room =
          procedure.roomLabel ?? procedure.scheduledCases?.[0]?.roomLabel ?? null;
        const duration = [
          procedure.estimatedDurationMinutes
            ? `${procedure.estimatedDurationMinutes} min planned`
            : null,
          procedure.actualDurationMinutes
            ? `${procedure.actualDurationMinutes} min taken`
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
        return (
          <AccordionItem
            key={procedure.id}
            value={procedure.id}
            className="border-gray-200 dark:border-zinc-800"
          >
            <AccordionTrigger className={TRIGGER}>
              <Syringe
                className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <HeaderDate date={procedure.scheduledDate} />
                <p
                  className="mt-0.5 whitespace-normal [overflow-wrap:anywhere] text-xs text-gray-800 dark:text-zinc-200"
                  style={{ fontWeight: 600 }}
                >
                  {procedure.displayName}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {status ? (
                    <Badge
                      variant="outline"
                      className={`px-1.5 py-0 text-[0.625rem] font-normal ${TONE_BADGE[tone]}`}
                    >
                      {status}
                    </Badge>
                  ) : null}
                  {procedure.category ? (
                    <Badge
                      variant="outline"
                      className="px-1.5 py-0 text-[0.625rem] font-normal"
                    >
                      {procedure.category}
                    </Badge>
                  ) : null}
                  {procedure.packageName ? (
                    <Badge
                      variant="outline"
                      className="border-violet-200 px-1.5 py-0 text-[0.625rem] font-normal text-violet-700 dark:border-violet-900 dark:text-violet-300"
                    >
                      {procedure.packageName}
                    </Badge>
                  ) : null}
                  {procedure.complications ? (
                    <Badge
                      variant="outline"
                      className="border-red-200 bg-red-50 px-1.5 py-0 text-[0.625rem] font-normal text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
                    >
                      Complication noted
                    </Badge>
                  ) : null}
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 px-3 pt-1 pb-3">
              <Note label="What it is" text={procedure.description} />
              <Facts
                facts={[
                  [
                    "When",
                    [
                      shortDate(procedure.scheduledDate),
                      procedure.scheduledTime
                        ? formatPatientSidebarTimeRange(procedure.scheduledTime, null)
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ],
                  ["Doctor", procedure.doctorName],
                  ["Room", room],
                  ["Department", procedure.departmentName],
                  ["Duration", duration || null],
                  ["Consent", procedure.consentStatus],
                  [
                    "Anaesthesia",
                    procedure.anesthesiaType && procedure.anesthesiaType !== "None"
                      ? procedure.anesthesiaType
                      : null,
                  ],
                  ["Branch", procedure.branchName || null],
                  [
                    "Charge",
                    procedure.totalCost ? formatMoney(procedure.totalCost) : null,
                  ],
                ]}
              />
              <Note label="Instructions" text={procedure.specialInstructions} />
              <Note
                label="Outcome"
                text={procedure.outcome}
                tone="!text-emerald-600 dark:!text-emerald-400"
              />
              <Note
                label="Complications"
                text={procedure.complications}
                tone="!text-red-600 dark:!text-red-400"
              />
              <Note label="Post-procedure notes" text={procedure.postOpNotes} />
              <Note label="Procedure notes" text={procedure.procedureNotes} />
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

/**
 * The patient's invoices, one fold each, newest first: what was billed line by
 * line, the totals with discount and tax, every payment and how it was made,
 * and whether anything is still due — overdue said outright.
 */
export function InvoicesHistory({
  invoices,
}: {
  invoices: AppointmentPatientJourneyInvoice[];
}) {
  const unique = invoices.filter(
    (item, index, all) => all.findIndex((other) => other.id === item.id) === index,
  );
  if (!unique.length) return null;

  return (
    <Accordion type="multiple" defaultValue={[unique[0].id]} className={ACCORDION}>
      {unique.map((invoice) => {
        const state = resolveInvoiceState(invoice);
        const money = (value: number) => formatMoney(value, invoice.currency);
        const lines = invoice.lineItems ?? [];
        return (
          <AccordionItem
            key={invoice.id}
            value={invoice.id}
            className="border-gray-200 dark:border-zinc-800"
          >
            <AccordionTrigger className={TRIGGER}>
              <Receipt
                className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <HeaderDate date={invoice.invoiceDate} />
                <p className="mt-0.5 whitespace-normal [overflow-wrap:anywhere] text-[0.6875rem] font-normal text-gray-500 dark:text-zinc-400">
                  {invoice.invoiceNumber}
                  {invoice.itemNames?.length
                    ? ` · ${invoice.itemNames.join(", ")}`
                    : ""}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <Badge
                    variant="outline"
                    className={`px-1.5 py-0 text-[0.625rem] font-normal ${TONE_BADGE[state.tone]}`}
                  >
                    {state.label}
                  </Badge>
                  <span
                    className="text-xs tabular-nums text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {money(invoice.total)}
                  </span>
                  {invoice.amountDue > 0 ? (
                    <span className="text-[0.6875rem] tabular-nums text-amber-700 dark:text-amber-400">
                      {money(invoice.amountDue)} due
                    </span>
                  ) : null}
                </div>
              </div>
            </AccordionTrigger>
            <AccordionContent className="space-y-3 px-3 pt-1 pb-3">
              {lines.length ? (
                <div className="overflow-hidden rounded-md border border-gray-200 dark:border-zinc-800">
                  <table className="w-full text-[0.6875rem]">
                    <thead className="bg-gray-50 text-left text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                      <tr>
                        <th className="px-2 py-1 font-normal">Item</th>
                        <th className="px-2 py-1 text-right font-normal">Qty</th>
                        <th className="px-2 py-1 text-right font-normal">Rate</th>
                        <th className="px-2 py-1 text-right font-normal">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
                      {lines.map((line, index) => {
                        const kind = humanizeServiceType(line.serviceType);
                        return (
                          <tr key={`${line.description}-${index}`}>
                            <td className="px-2 py-1 text-gray-800 dark:text-zinc-200">
                              {line.description}
                              {kind && kind.toLowerCase() !== line.description.toLowerCase() ? (
                                <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                  {kind}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums text-gray-600 dark:text-zinc-300">
                              {line.qty}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums text-gray-600 dark:text-zinc-300">
                              {money(line.rate)}
                            </td>
                            <td className="px-2 py-1 text-right tabular-nums text-gray-900 dark:text-white">
                              {money(line.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              <dl className="ml-auto grid w-full max-w-[16rem] grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[0.6875rem] tabular-nums">
                {(
                  [
                    ["Subtotal", invoice.subtotal, false],
                    ["Discount", invoice.discount ? -invoice.discount : 0, false],
                    ["Tax", invoice.tax, false],
                    ["Total", invoice.total, true],
                    ["Paid", invoice.amountPaid, false],
                    ["Due", invoice.amountDue, true],
                  ] as [string, number, boolean][]
                )
                  .filter(([label, value]) =>
                    label === "Total" || label === "Paid" || label === "Due"
                      ? true
                      : Boolean(value),
                  )
                  .map(([label, value, strong]) => (
                    <div key={label} className="contents">
                      <dt className="text-gray-500 dark:text-zinc-400">{label}</dt>
                      <dd
                        className={`text-right ${
                          label === "Due" && value > 0
                            ? "text-amber-700 dark:text-amber-400"
                            : "text-gray-900 dark:text-white"
                        }`}
                        style={{ fontWeight: strong ? 600 : 400 }}
                      >
                        {money(value)}
                      </dd>
                    </div>
                  ))}
              </dl>

              {invoice.payments?.length ? (
                <div>
                  <p className={LABEL}>Payments</p>
                  <ul className="mt-1 space-y-0.5 text-[0.6875rem]">
                    {invoice.payments.map((payment, index) => (
                      <li
                        key={`${payment.reference ?? "payment"}-${index}`}
                        className="flex items-baseline justify-between gap-2"
                      >
                        <span className="text-gray-700 dark:text-zinc-300">
                          {payment.method}
                          <span className="text-gray-400 dark:text-zinc-500">
                            {payment.paidAt ? ` · ${dateTime(payment.paidAt)}` : ""}
                            {payment.reference ? ` · ${payment.reference}` : ""}
                            {payment.status && payment.status !== "success"
                              ? ` · ${payment.status}`
                              : ""}
                          </span>
                          {/* The note typed at Collect payment (07-12-2026). */}
                          {payment.note ? (
                            <span className="block whitespace-pre-wrap break-words italic text-gray-500 dark:text-zinc-400">
                              {payment.note}
                            </span>
                          ) : null}
                        </span>
                        <span className="tabular-nums text-gray-900 dark:text-white">
                          {money(payment.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : invoice.paidAt ? (
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  Paid {dateTime(invoice.paidAt)}
                  {invoice.paymentMethod ? ` · ${invoice.paymentMethod}` : ""}
                </p>
              ) : null}

              <Facts
                facts={[
                  ["Due date", invoice.amountDue > 0 ? shortDate(invoice.dueDate) : null],
                  [
                    "Refund",
                    invoice.refundStatus && invoice.refundStatus !== "none"
                      ? invoice.refundStatus
                      : null,
                  ],
                ]}
              />
              <Note label="Waived" text={invoice.waived ? invoice.waivedReason || "Waived" : null} />
              <Note label="Notes" text={invoice.notes} />

              <a
                href={`/billing/invoices/${invoice.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                Open invoice
              </a>
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}
