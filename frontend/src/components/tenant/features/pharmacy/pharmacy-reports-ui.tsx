"use client";

import { toast } from "sonner";
import { BarChart3 } from "lucide-react";
import {
  PHARMACY_VALUATION_BASES,
  PHARMACY_VALUATION_BASIS_LABELS,
  type PharmacyAuditTrailReport,
  type PharmacyClosingStock,
  type PharmacyInventoryAgeingReport,
  type PharmacyMarginReport,
  type PharmacyOutstandingRefundsReport,
  type PharmacyUnclaimedWriteOffsReport,
  type PharmacyDayEndReport,
  type PharmacyGrnRegisterReport,
  type PharmacyMovementReport,
  type PharmacyPatientCreditReport,
  type PharmacyRxConversion,
  type PharmacySalesReport,
  type PharmacySupplierRecoveryReport,
  type PharmacyValuationReport,
} from "@/services/pharmacy.service";

export const formatInr = (value: number) =>
  "₹" +
  value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const num = (value: number) => value.toLocaleString("en-IN");

/**
 * Hand the browser a CSV.
 *
 * Values are quoted and internal quotes doubled — a medicine name containing a
 * comma is ordinary, and an unquoted one silently shifts every column after it.
 * The BOM is there so Excel opens rupee symbols and Indian names as UTF-8
 * rather than mojibake, which is the difference between a usable file and a
 * complaint.
 */
export function downloadCsv(
  filename: string,
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number>>,
) {
  const escape = (value: string | number) =>
    `"${String(value).replace(/"/g, '""')}"`;

  const csv = [
    headers.map(escape).join(","),
    ...rows.map((row) => row.map(escape).join(",")),
  ].join("\r\n");

  const blob = new Blob([`﻿${csv}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

/**
 * Print the rows on screen as a PDF, through the browser's own print dialog.
 *
 * §10 asks for PDF export on every report and there is no PDF library on the
 * frontend. Rather than adding one, this hands the browser a clean A4
 * document — every desktop print dialog has "Save as PDF", so the file the
 * accountant gets is a real PDF and the bundle does not grow by half a
 * megabyte to produce it.
 *
 * The heading carries the period and the moment it was printed. A report
 * without those two facts is a page of numbers nobody can place, and somebody
 * always finds one on a desk three months later.
 */
export function printReport(input: {
  title: string;
  subtitle: string;
  headers: readonly string[];
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
  /** Column indexes to right-align, because money read left-aligned is unreadable. */
  numericColumns?: readonly number[];
  footNote?: string;
}) {
  const sheet = window.open("", "_blank", "width=900,height=1000");
  if (!sheet) {
    toast.error("Allow pop-ups to print this report");
    return;
  }

  const escapeHtml = (value: string | number) =>
    String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const numeric = new Set(input.numericColumns ?? []);
  const head = input.headers
    .map(
      (header, index) =>
        `<th class="${numeric.has(index) ? "num" : ""}">${escapeHtml(header)}</th>`,
    )
    .join("");
  const body = input.rows
    .map(
      (row) =>
        `<tr>${row
          .map(
            (cell, index) =>
              `<td class="${numeric.has(index) ? "num" : ""}">${escapeHtml(cell)}</td>`,
          )
          .join("")}</tr>`,
    )
    .join("");

  sheet.document.write(`<!doctype html><html><head><meta charset="utf-8" />
    <title>${escapeHtml(input.title)}</title>
    <style>
      @page { size: A4 landscape; margin: 12mm; }
      body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #111; }
      h1 { font-size: 16px; margin: 0 0 2px; }
      .sub { font-size: 11px; color: #555; margin: 0 0 14px; }
      table { width: 100%; border-collapse: collapse; }
      th, td { padding: 5px 7px; font-size: 10px; border-bottom: 1px solid #e5e5e5; text-align: left; }
      th { text-transform: uppercase; letter-spacing: .04em; font-size: 9px; color: #555; border-bottom: 1px solid #999; }
      .num { text-align: right; font-variant-numeric: tabular-nums; }
      /* Repeat the header on every page — a table that spills over a page
         break with no header is a column-counting exercise. */
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
      .foot { margin-top: 14px; font-size: 9px; color: #666; }
    </style></head><body>
    <h1>${escapeHtml(input.title)}</h1>
    <p class="sub">${escapeHtml(input.subtitle)} &middot; printed ${escapeHtml(
      new Date().toLocaleString("en-IN"),
    )}</p>
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    ${input.footNote ? `<p class="foot">${escapeHtml(input.footNote)}</p>` : ""}
  </body></html>`);
  sheet.document.close();
  sheet.focus();
  sheet.print();
}

const thClass =
  "px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400 whitespace-nowrap";
const thNum = `${thClass} text-right`;
const tdClass =
  "px-3 py-2 text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap";
const tdNum = `${tdClass} text-right tabular-nums`;
const trClass = "border-t border-gray-100 dark:border-zinc-800";
const totalRowClass =
  "border-t-2 border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900";

function TableShell({
  count,
  emptyNote,
  children,
}: {
  count: number;
  emptyNote: string;
  children: React.ReactNode;
}) {
  if (count === 0) {
    return (
      <p className="text-xs text-gray-400 dark:text-zinc-500 px-3 py-6 rounded-lg border border-gray-200 dark:border-zinc-800 text-center">
        {emptyNote}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      {children}
    </div>
  );
}

export function SalesReportTable({ report }: { report: PharmacySalesReport }) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="No sales in this period."
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Group</th>
            <th className={thNum}>Bills</th>
            <th className={thNum}>Qty</th>
            <th className={thNum}>Gross</th>
            <th className={thNum}>Discount</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>Tax</th>
            <th className={thNum}>Net</th>
            <th className={thNum}>Cost</th>
            <th className={thNum}>Margin</th>
            <th className={thNum}>Margin %</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.key} className={trClass}>
              <td className={tdClass}>{row.label}</td>
              <td className={tdNum}>{num(row.billCount)}</td>
              <td className={tdNum}>{num(row.qty)}</td>
              <td className={tdNum}>{formatInr(row.grossAmount)}</td>
              <td className={tdNum}>{formatInr(row.discountAmount)}</td>
              <td className={tdNum}>{formatInr(row.taxableValue)}</td>
              <td className={tdNum}>{formatInr(row.taxAmount)}</td>
              <td className={tdNum}>{formatInr(row.netAmount)}</td>
              <td className={tdNum}>{formatInr(row.cogs)}</td>
              <td
                className={tdNum}
                style={{ color: row.margin < 0 ? "#ef4444" : undefined }}
              >
                {formatInr(row.margin)}
              </td>
              <td
                className={tdNum}
                style={{ color: row.margin < 0 ? "#ef4444" : undefined }}
              >
                {row.marginPercent}%
              </td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass} style={{ fontWeight: 600 }}>
              Total
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {num(report.totals.billCount)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {num(report.totals.qty)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.grossAmount)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.discountAmount)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.taxableValue)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.taxAmount)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.netAmount)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.cogs)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.margin)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {report.totals.marginPercent}%
            </td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

export function RxConversionTable({
  report,
}: {
  report: PharmacyRxConversion;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="No prescriptions were written in this period."
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Prescriber</th>
            <th className={thNum}>Prescriptions</th>
            <th className={thNum}>Reached the counter</th>
            <th className={thNum}>Conversion</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.doctorId ?? "none"} className={trClass}>
              <td className={tdClass}>{row.doctorName}</td>
              <td className={tdNum}>{num(row.prescriptions)}</td>
              <td className={tdNum}>{num(row.dispensed)}</td>
              <td className={tdNum}>{row.conversionPercent}%</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass} style={{ fontWeight: 600 }}>
              Total
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {num(report.totals.prescriptions)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {num(report.totals.dispensed)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {report.totals.conversionPercent}%
            </td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

export function ClosingStockTable({
  report,
}: {
  report: PharmacyClosingStock;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="Nothing was on the shelf on this date."
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Code</th>
            <th className={thClass}>Medicine</th>
            <th className={thClass}>Category</th>
            <th className={thNum}>Qty</th>
            <th className={thNum}>Unit cost</th>
            <th className={thNum}>Value</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr
              key={`${row.medicineId}-${row.batchId ?? "none"}`}
              className={trClass}
            >
              <td className={tdClass}>{row.medicineCode}</td>
              <td className={tdClass}>{row.medicineName}</td>
              <td className={tdClass}>{row.category ?? "—"}</td>
              <td className={tdNum}>{num(row.stockQty)}</td>
              <td className={tdNum}>{formatInr(row.unitCost)}</td>
              <td className={tdNum}>{formatInr(row.stockValue)}</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass} colSpan={3} style={{ fontWeight: 600 }}>
              Total
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {num(report.totals.stockQty)}
            </td>
            <td className={tdNum} />
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(report.totals.stockValue)}
            </td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}


/**
 * Closing stock on four bases at once (§10 inventory reports).
 *
 * All four columns are shown together rather than behind a basis selector,
 * because the spread between them is the point: under a percent it is noise,
 * at ten percent the closing-stock figure depends entirely on which one the
 * reader picked, and a one-at-a-time screen hides that completely.
 */
export function ValuationTable({
  report,
}: {
  report: PharmacyValuationReport;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="No stock to value in this scope."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Item</th>
            <th className={thClass}>Category</th>
            <th className={thNum}>Qty</th>
            {PHARMACY_VALUATION_BASES.map((basis) => (
              <th key={basis} className={thNum}>
                {PHARMACY_VALUATION_BASIS_LABELS[basis]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.medicineId} className={trClass}>
              <td className={tdClass}>
                {row.medicineName}
                {row.hasUncostedStock ? (
                  <span
                    className="ml-1.5 text-[0.625rem] text-amber-600 dark:text-amber-400"
                    title="Some units on hand have no batch cost behind them, so batch-actual understates this row."
                  >
                    uncosted
                  </span>
                ) : null}
                <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {row.medicineCode}
                </span>
              </td>
              <td className={tdClass}>{row.category ?? "—"}</td>
              <td className={tdNum}>{row.stockQty}</td>
              {PHARMACY_VALUATION_BASES.map((basis) => (
                <td key={basis} className={tdNum}>
                  {formatInr(row.values[basis])}
                </td>
              ))}
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass}>Total</td>
            <td className={tdClass} />
            <td className={tdNum}>{report.stockQty}</td>
            {PHARMACY_VALUATION_BASES.map((basis) => (
              <td key={basis} className={tdNum}>
                {formatInr(report.totals[basis])}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

/** Fast, slow and non-moving, classified on days of cover (§10). */
export function MovementTable({ report }: { report: PharmacyMovementReport }) {
  return (
    <TableShell
      count={report.items.length}
      emptyNote="Nothing moved in this window."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Item</th>
            <th className={thClass}>Class</th>
            <th className={thNum}>Sold</th>
            <th className={thNum}>Per day</th>
            <th className={thNum}>On hand</th>
            <th className={thNum}>Days of cover</th>
            <th className={thNum}>Stock value</th>
          </tr>
        </thead>
        <tbody>
          {report.items.map((row) => (
            <tr key={row.medicineId} className={trClass}>
              <td className={tdClass}>{row.medicineName}</td>
              <td className={tdClass}>{row.movement}</td>
              <td className={tdNum}>{row.soldQty}</td>
              <td className={tdNum}>{row.dailyVelocity}</td>
              <td className={tdNum}>{row.onHandQty}</td>
              {/* Null means nothing is moving at all, which is a different
                  fact from "zero days left" and must not read as one. */}
              <td className={tdNum}>{row.daysOfCover ?? "—"}</td>
              <td className={tdNum}>{formatInr(row.stockValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableShell>
  );
}

/** Deliveries received in a period (§10 purchase reports). */
export function GrnRegisterTable({
  report,
}: {
  report: PharmacyGrnRegisterReport;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="No goods received in this period."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Receipt</th>
            <th className={thClass}>Supplier</th>
            <th className={thClass}>Supplier invoice</th>
            <th className={thNum}>Lines</th>
            <th className={thNum}>Charged</th>
            <th className={thNum}>Free</th>
            <th className={thNum}>Value</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.id} className={trClass}>
              <td className={tdClass}>
                {row.code}
                <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {row.receiptDate}
                </span>
              </td>
              <td className={tdClass}>{row.supplierName}</td>
              <td className={tdClass}>
                {row.unmatched ? (
                  // The one thing this register exists to surface: a delivery
                  // that can never be reconciled against a bill.
                  <span className="text-amber-600 dark:text-amber-400">
                    no invoice number
                  </span>
                ) : (
                  <>
                    {row.supplierInvoiceNo}
                    <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                      {row.supplierInvoiceDate ?? "—"}
                    </span>
                  </>
                )}
              </td>
              <td className={tdNum}>{row.lineCount}</td>
              <td className={tdNum}>{row.chargedQty}</td>
              <td className={tdNum}>{row.freeQty}</td>
              <td className={tdNum}>{formatInr(row.totalValue)}</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass}>{report.totals.receipts} receipts</td>
            <td className={tdClass} />
            <td className={tdClass} />
            <td className={tdNum} />
            <td className={tdNum}>{report.totals.chargedQty}</td>
            <td className={tdNum}>{report.totals.freeQty}</td>
            <td className={tdNum}>{formatInr(report.totals.totalValue)}</td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

/** Who the clinic lost money on, and who credited it back (§10). */
export function SupplierRecoveryTable({
  report,
}: {
  report: PharmacySupplierRecoveryReport;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="No write-offs or returns in this period."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Supplier</th>
            <th className={thNum}>Written off</th>
            <th className={thNum}>Returned</th>
            <th className={thNum}>Credited</th>
            <th className={thNum}>Recovery</th>
            <th className={thNum}>Settled</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.supplierId ?? row.supplierName} className={trClass}>
              <td className={tdClass}>{row.supplierName}</td>
              <td className={tdNum}>
                {formatInr(row.writtenOffValue)}
                <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {row.writtenOffQty} units
                </span>
              </td>
              <td className={tdNum}>{formatInr(row.returnedValue)}</td>
              <td className={tdNum}>{formatInr(row.settledValue)}</td>
              <td
                className={tdNum}
                style={{
                  color: row.recoveryPercent < 50 ? "#dc2626" : undefined,
                }}
              >
                {row.recoveryPercent}%
              </td>
              <td className={tdNum}>{row.settlementPercent}%</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass}>All suppliers</td>
            <td className={tdNum}>{formatInr(report.totals.writtenOffValue)}</td>
            <td className={tdNum}>{formatInr(report.totals.returnedValue)}</td>
            <td className={tdNum}>{formatInr(report.totals.settledValue)}</td>
            <td className={tdNum}>{report.totals.recoveryPercent}%</td>
            <td className={tdNum}>{report.totals.settlementPercent}%</td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

/**
 * Who changed what (§10 compliance, §12).
 *
 * Field names, never values. The ledger seal already proves nothing was
 * tampered with; this answers the different question, which is who touched it
 * — and showing before-and-after values would turn a compliance screen into a
 * second, unguarded copy of every record on it.
 */
export function AuditTrailTable({
  report,
}: {
  report: PharmacyAuditTrailReport;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="Nothing was changed in this period."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>When</th>
            <th className={thClass}>Who</th>
            <th className={thClass}>Action</th>
            <th className={thClass}>Record</th>
            <th className={thClass}>Fields changed</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.id} className={trClass}>
              <td className={tdClass}>
                {new Date(row.at).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </td>
              <td className={tdClass}>{row.actorName ?? "Unknown user"}</td>
              <td className={tdClass}>{row.action}</td>
              <td className={tdClass}>
                {row.entityType.replace(/^pharmacy_/, "").replace(/_/g, " ")}
              </td>
              <td className={tdClass}>
                {row.changedFields.length ? (
                  <span className="whitespace-normal">
                    {row.changedFields.join(", ")}
                  </span>
                ) : (
                  <span className="text-gray-400 dark:text-zinc-500">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableShell>
  );
}


/**
 * Who owes the pharmacy, and how long they have owed it.
 *
 * Ordered by the age of the oldest unpaid bill rather than by amount. A ₹500
 * balance from March is a collection problem; a ₹5,000 one from last week is a
 * normal account, and sorting by size puts the wrong one at the top.
 */
export function PatientCreditTable({
  report,
}: {
  report: PharmacyPatientCreditReport;
}) {
  return (
    <TableShell
      count={report.rows.length}
      emptyNote="Nothing outstanding — every bill is settled."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Customer</th>
            <th className={thNum}>Bills</th>
            <th className={thNum}>Oldest</th>
            <th className={thNum}>0&ndash;30</th>
            <th className={thNum}>31&ndash;60</th>
            <th className={thNum}>61&ndash;90</th>
            <th className={thNum}>90+</th>
            <th className={thNum}>Outstanding</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => (
            <tr key={row.key} className={trClass}>
              <td className={tdClass}>
                {row.customerName}
                <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  {row.customerMobile ?? "no contact number"}
                </span>
              </td>
              <td className={tdNum}>{row.billCount}</td>
              <td
                className={tdNum}
                style={{ color: row.oldestDays > 90 ? "#dc2626" : undefined }}
              >
                {row.oldestDays}d
              </td>
              <td className={tdNum}>{formatInr(row.buckets.current)}</td>
              <td className={tdNum}>{formatInr(row.buckets.days30)}</td>
              <td className={tdNum}>{formatInr(row.buckets.days60)}</td>
              <td className={tdNum} style={{ color: row.buckets.days90Plus > 0 ? "#dc2626" : undefined }}>
                {formatInr(row.buckets.days90Plus)}
              </td>
              <td className={tdNum}>{formatInr(row.outstanding)}</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass}>{report.totals.customers} customers</td>
            <td className={tdNum}>{report.totals.bills}</td>
            <td className={tdNum} />
            <td className={tdNum}>{formatInr(report.totals.current)}</td>
            <td className={tdNum}>{formatInr(report.totals.days30)}</td>
            <td className={tdNum}>{formatInr(report.totals.days60)}</td>
            <td className={tdNum}>{formatInr(report.totals.days90Plus)}</td>
            <td className={tdNum}>{formatInr(report.totals.outstanding)}</td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}


/**
 * The counter's closing position for a day (§7).
 *
 * A tender-wise sales report says what was sold. This says what should be in
 * the drawer — and the difference between those two sentences is the whole
 * point, because a bill settled from an advance topped up last week is revenue
 * today and cash on some earlier day.
 */
export function DayEndTable({ report }: { report: PharmacyDayEndReport }) {
  return (
    <TableShell
      count={report.methods.length}
      emptyNote="Nothing was taken at the counter on this day."
    >
      <table className="w-full">
        <thead>
          <tr>
            <th className={thClass}>Tender</th>
            <th className={thNum}>Collected</th>
            <th className={thNum}>Refunded</th>
            <th className={thNum}>Net</th>
          </tr>
        </thead>
        <tbody>
          {report.methods.map((row) => (
            <tr key={row.method} className={trClass}>
              <td className={tdClass}>{row.method}</td>
              <td className={tdNum}>{formatInr(row.collected)}</td>
              <td className={tdNum}>
                {row.refunded > 0 ? `-${formatInr(row.refunded)}` : "—"}
              </td>
              <td className={tdNum}>{formatInr(row.net)}</td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass}>Expected in hand &amp; bank</td>
            <td className={tdNum} />
            <td className={tdNum} />
            <td className={tdNum}>{formatInr(report.expectedTotal)}</td>
          </tr>
          {/* Below the line on purpose. These two settle bills but are not
              money that moved today, and a reader totalling the column above
              must not accidentally pick them up. */}
          <tr className={trClass}>
            <td className={tdClass}>
              From patient advances
              <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                banked on an earlier day — not in today&rsquo;s drawer
              </span>
            </td>
            <td className={tdNum} />
            <td className={tdNum} />
            <td className={tdNum}>{formatInr(report.walletSettled)}</td>
          </tr>
          <tr className={trClass}>
            <td className={tdClass}>
              Billed and unpaid
              <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                revenue, not cash
              </span>
            </td>
            <td className={tdNum} />
            <td className={tdNum} />
            <td className={tdNum}>{formatInr(report.dueAmount)}</td>
          </tr>
        </tbody>
      </table>
    </TableShell>
  );
}

/**
 * What each item actually earned (§11).
 *
 * The margin column on the sales report answers "did the pharmacy make money
 * this month". This answers "on what", which is the question that changes an
 * order: an item moving well at two percent is a different decision from one
 * moving slowly at forty.
 *
 * The unpriced strip is not decoration. Lines dispensed from a batch with no
 * cost recorded cannot have a margin, and the engine excludes them rather than
 * calling their cost zero — which would report the revenue as pure profit and
 * flatter the total. Excluding them silently would flatter it just as much, so
 * the reader is told what the figure does not cover.
 */
export function MarginReportTable({
  report,
}: {
  report: PharmacyMarginReport;
}) {
  return (
    <>
      {report.unpriced.lineCount > 0 ? (
        <div className="px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
          <p className="text-xs text-amber-900 dark:text-amber-300">
            {report.unpriced.note}
          </p>
        </div>
      ) : null}
      <TableShell
        count={report.rows.length}
        emptyNote="Nothing was dispensed in this period."
      >
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Item</th>
              <th className={thClass}>Category</th>
              <th className={thNum}>Qty</th>
              <th className={thNum}>Revenue</th>
              <th className={thNum}>Cost</th>
              <th className={thNum}>Margin</th>
              <th className={thNum}>Margin %</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.medicineId} className={trClass}>
                <td className={tdClass}>{row.medicineName}</td>
                <td className={tdClass}>{row.category ?? "—"}</td>
                <td className={tdNum}>{num(row.qty)}</td>
                <td className={tdNum}>{formatInr(row.revenue)}</td>
                <td className={tdNum}>{formatInr(row.cost)}</td>
                <td
                  className={tdNum}
                  style={{
                    color: row.marginAmount < 0 ? "#ef4444" : undefined,
                  }}
                >
                  {formatInr(row.marginAmount)}
                </td>
                <td className={tdNum}>{row.marginPercent}%</td>
              </tr>
            ))}
            <tr className={totalRowClass}>
              <td className={tdClass} colSpan={2} style={{ fontWeight: 600 }}>
                Total
              </td>
              <td className={tdNum} />
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totals.revenue)}
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totals.cost)}
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totals.marginAmount)}
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {report.totals.marginPercent}%
              </td>
            </tr>
          </tbody>
        </table>
      </TableShell>
    </>
  );
}

/**
 * How long the stock on the shelf has been sitting (§9).
 *
 * Age is counted from when the batch was received, not from when it was made —
 * a strip manufactured a year ago and delivered last week is a week old to the
 * pharmacy, and dating it from manufacture would report perfectly fresh stock
 * as ancient.
 *
 * Expiry sits beside age deliberately. Old and expiring is a write-off waiting
 * to happen; old and years from expiry is money that could be moved with a
 * scheme. The two columns are the difference between those decisions.
 */
export function InventoryAgeingTable({
  report,
}: {
  report: PharmacyInventoryAgeingReport;
}) {
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {report.buckets.map((bucket) => (
          <div
            key={bucket.label}
            className="px-3 py-2 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900"
          >
            <div className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
              {bucket.label}
            </div>
            <div className="text-sm text-gray-900 dark:text-white">
              {formatInr(bucket.stockValue)}
            </div>
            <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {num(bucket.batchCount)} batch
              {bucket.batchCount === 1 ? "" : "es"}
            </div>
          </div>
        ))}
      </div>
      {report.undated.batchCount > 0 ? (
        <div className="px-4 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
          <p className="text-xs text-amber-900 dark:text-amber-300">
            {report.undated.note}
          </p>
        </div>
      ) : null}
      <TableShell
        count={report.oldest.length}
        emptyNote="Nothing is sitting on the shelf."
      >
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Medicine</th>
              <th className={thClass}>Batch</th>
              <th className={thNum}>Age</th>
              <th className={thNum}>To expiry</th>
              <th className={thNum}>Qty</th>
              <th className={thNum}>Value</th>
            </tr>
          </thead>
          <tbody>
            {report.oldest.map((row) => (
              <tr key={row.batchId} className={trClass}>
                <td className={tdClass}>{row.medicineName}</td>
                <td className={tdClass}>{row.batchNo ?? "—"}</td>
                <td className={tdNum}>
                  {/* Undated is not the same as new, and must not read as 0. */}
                  {row.ageDays === null ? "—" : `${num(row.ageDays)}d`}
                </td>
                <td
                  className={tdNum}
                  style={{
                    color:
                      row.daysToExpiry !== null && row.daysToExpiry <= 90
                        ? "#ef4444"
                        : undefined,
                  }}
                >
                  {row.daysToExpiry === null
                    ? "—"
                    : `${num(row.daysToExpiry)}d`}
                </td>
                <td className={tdNum}>{num(row.stockQty)}</td>
                <td className={tdNum}>{formatInr(row.stockValue)}</td>
              </tr>
            ))}
            <tr className={totalRowClass}>
              <td className={tdClass} colSpan={4} style={{ fontWeight: 600 }}>
                All stock
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {num(report.totals.stockQty)}
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totals.stockValue)}
              </td>
            </tr>
          </tbody>
        </table>
      </TableShell>
    </>
  );
}

/**
 * Losses never put to the supplier at all (§4).
 *
 * The recovery report says what share of a distributor's losses came back as
 * credit. It cannot say which specific losses were never claimed, and those
 * are the ones that quietly stay lost — nobody chases a percentage.
 */
export function UnclaimedWriteOffsTable({
  report,
}: {
  report: PharmacyUnclaimedWriteOffsReport;
}) {
  return (
    <>
      <div className="px-4 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {report.note}
        </p>
      </div>
      <TableShell
        count={report.rows.length}
        emptyNote="Every approved write-off on supplier stock has a return against it."
      >
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Code</th>
              <th className={thClass}>Medicine</th>
              <th className={thClass}>Batch</th>
              <th className={thClass}>Reason</th>
              <th className={thClass}>Supplier</th>
              <th className={thClass}>Approved</th>
              <th className={thNum}>Qty</th>
              <th className={thNum}>Lost</th>
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.writeOffId} className={trClass}>
                <td className={tdClass}>{row.code}</td>
                <td className={tdClass}>{row.medicineName}</td>
                <td className={tdClass}>{row.batchNo ?? "—"}</td>
                <td className={tdClass}>{row.reason}</td>
                <td className={tdClass}>{row.supplierName ?? "—"}</td>
                <td className={tdClass}>{row.approvedAt ?? "—"}</td>
                <td className={tdNum}>{num(row.quantity)}</td>
                <td className={tdNum}>{formatInr(row.lostValue)}</td>
              </tr>
            ))}
            <tr className={totalRowClass}>
              <td className={tdClass} colSpan={7} style={{ fontWeight: 600 }}>
                Never claimed
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totalLostValue)}
              </td>
            </tr>
          </tbody>
        </table>
      </TableShell>
    </>
  );
}

/**
 * Money owed back to patients (§5).
 *
 * The mirror of the payables ageing. The clinic could always say to the rupee
 * what it owed every distributor and had no way to ask what it owed the people
 * who had handed medicines back over the counter.
 *
 * Oldest first, and the row carries the button that settles it: a list of
 * people owed money is only useful next to the act of paying them, and sending
 * somebody to a different screen to do it is how a fortnight-old refund
 * becomes a complaint.
 */
export function OutstandingRefundsTable({
  report,
  onRecordRefund,
}: {
  report: PharmacyOutstandingRefundsReport;
  /** Omitted when the user may not record a refund: the button is hidden. */
  onRecordRefund?: (
    row: PharmacyOutstandingRefundsReport["rows"][number],
  ) => void;
}) {
  return (
    <>
      <div className="px-4 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {report.note}
        </p>
      </div>
      <TableShell
        count={report.rows.length}
        emptyNote="Every credit note has been refunded in full."
      >
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Note</th>
              <th className={thClass}>Date</th>
              <th className={thClass}>Customer</th>
              <th className={thNum}>Note total</th>
              <th className={thNum}>Refunded</th>
              <th className={thNum}>Outstanding</th>
              <th className={thNum}>Waiting</th>
              <th className={thClass} />
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row) => (
              <tr key={row.creditNoteId} className={trClass}>
                <td className={tdClass}>{row.noteNumber}</td>
                <td className={tdClass}>{row.noteDate}</td>
                <td className={tdClass}>{row.customerName}</td>
                <td className={tdNum}>{formatInr(row.totalAmount)}</td>
                <td className={tdNum}>{formatInr(row.refundedAmount)}</td>
                <td className={tdNum} style={{ fontWeight: 600 }}>
                  {formatInr(row.outstandingAmount)}
                </td>
                <td
                  className={tdNum}
                  style={{
                    // A fortnight is the point where somebody rings up angry.
                    color: row.daysOutstanding >= 14 ? "#ef4444" : undefined,
                  }}
                >
                  {num(row.daysOutstanding)}d
                </td>
                <td className={tdClass}>
                  {onRecordRefund ? (
                    <button
                      type="button"
                      onClick={() => onRecordRefund(row)}
                      className="h-7 px-2.5 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
                    >
                      Record refund
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            <tr className={totalRowClass}>
              <td className={tdClass} colSpan={5} style={{ fontWeight: 600 }}>
                Owed to patients
              </td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(report.totalOutstanding)}
              </td>
              <td className={tdNum} />
              <td className={tdClass} />
            </tr>
          </tbody>
        </table>
      </TableShell>
    </>
  );
}

export function ReportEmptyState({ label }: { label: string }) {
  return (
    <div className="text-center py-12">
      <BarChart3 className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        Could not build the {label} report
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        Try a different period
      </p>
    </div>
  );
}
