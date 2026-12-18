"use client";

import { FileSpreadsheet } from "lucide-react";
import {
  type PharmacyGstCdnRow,
  type PharmacyGstr1,
  type PharmacyGstr3b,
  type PharmacyPurchaseRegister,
} from "@/services/pharmacy.service";

export const formatInr = (value: number) =>
  "₹" +
  value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

/**
 * A return section.
 *
 * Every table on this page is wide and every one of them is read against a
 * portal form, so they all scroll inside their own box rather than pushing the
 * page sideways.
 */
function Section({
  title,
  note,
  count,
  children,
}: {
  title: string;
  note?: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <h3
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider whitespace-nowrap">
          {count} {count === 1 ? "row" : "rows"}
        </span>
      </div>
      {note ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400 mb-2">{note}</p>
      ) : null}
      {count === 0 ? (
        <p className="text-xs text-gray-400 dark:text-zinc-500 px-3 py-4 rounded-lg border border-gray-200 dark:border-zinc-800">
          Nothing in this period.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          {children}
        </div>
      )}
    </div>
  );
}

const thClass =
  "px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400 whitespace-nowrap";
const thNum = `${thClass} text-right`;
const tdClass =
  "px-3 py-2 text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap";
const tdNum = `${tdClass} text-right tabular-nums`;
const trClass = "border-t border-gray-100 dark:border-zinc-800";

export function Gstr1B2bTable({ rows }: { rows: PharmacyGstr1["b2b"] }) {
  const flattened = rows.flatMap((buyer) =>
    buyer.invoices.map((invoice) => ({ buyer, invoice })),
  );

  return (
    <Section
      title="B2B — registered buyers"
      note="One row per invoice, grouped by buyer GSTIN. Tax is stated per rate, which is how the portal wants it."
      count={flattened.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Buyer GSTIN</th>
            <th className={thClass}>Buyer</th>
            <th className={thClass}>Invoice</th>
            <th className={thClass}>Date</th>
            <th className={thNum}>Value</th>
            <th className={thClass}>Place of supply</th>
            <th className={thNum}>Rate</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>IGST</th>
            <th className={thNum}>CGST</th>
            <th className={thNum}>SGST</th>
          </tr>
        </thead>
        <tbody>
          {flattened.map(({ buyer, invoice }) =>
            invoice.items.map((item, index) => (
              <tr key={`${invoice.invoiceNumber}-${item.ratePercent}`} className={trClass}>
                {index === 0 ? (
                  <>
                    <td className={tdClass} rowSpan={invoice.items.length}>
                      {buyer.buyerGstin}
                    </td>
                    <td className={tdClass} rowSpan={invoice.items.length}>
                      {buyer.buyerName ?? "—"}
                    </td>
                    <td className={tdClass} rowSpan={invoice.items.length}>
                      {invoice.invoiceNumber}
                    </td>
                    <td className={tdClass} rowSpan={invoice.items.length}>
                      {invoice.invoiceDate}
                    </td>
                    <td className={tdNum} rowSpan={invoice.items.length}>
                      {formatInr(invoice.invoiceValue)}
                    </td>
                    <td className={tdClass} rowSpan={invoice.items.length}>
                      {invoice.placeOfSupply ?? "—"}
                    </td>
                  </>
                ) : null}
                <td className={tdNum}>{item.ratePercent}%</td>
                <td className={tdNum}>{formatInr(item.taxableValue)}</td>
                <td className={tdNum}>{formatInr(item.igst)}</td>
                <td className={tdNum}>{formatInr(item.cgst)}</td>
                <td className={tdNum}>{formatInr(item.sgst)}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </Section>
  );
}

export function Gstr1B2csTable({ rows }: { rows: PharmacyGstr1["b2cs"] }) {
  return (
    <Section
      title="B2CS — unregistered, summarised"
      note="Counter sales are not listed invoice by invoice; they are summed per place of supply and rate."
      count={rows.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Supply</th>
            <th className={thClass}>Place of supply</th>
            <th className={thNum}>Rate</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>IGST</th>
            <th className={thNum}>CGST</th>
            <th className={thNum}>SGST</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={`${row.supplyType}-${row.placeOfSupply}-${row.ratePercent}`}
              className={trClass}
            >
              <td className={tdClass}>{row.supplyType}</td>
              <td className={tdClass}>{row.placeOfSupply ?? "—"}</td>
              <td className={tdNum}>{row.ratePercent}%</td>
              <td className={tdNum}>{formatInr(row.taxableValue)}</td>
              <td className={tdNum}>{formatInr(row.igst)}</td>
              <td className={tdNum}>{formatInr(row.cgst)}</td>
              <td className={tdNum}>{formatInr(row.sgst)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

export function Gstr1CdnTable({
  title,
  rows,
}: {
  title: string;
  rows: PharmacyGstCdnRow[];
}) {
  return (
    <Section
      title={title}
      note="Each note names the invoice it reverses, and reverses tax at the rate that invoice charged rather than today's."
      count={rows.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Note</th>
            <th className={thClass}>Date</th>
            <th className={thClass}>Type</th>
            <th className={thClass}>Against invoice</th>
            <th className={thClass}>Buyer</th>
            <th className={thNum}>Value</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>Tax</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const taxable = row.items.reduce(
              (sum, item) => sum + item.taxableValue,
              0,
            );
            const tax = row.items.reduce(
              (sum, item) => sum + item.igst + item.cgst + item.sgst + item.cess,
              0,
            );
            return (
              <tr key={row.noteNumber} className={trClass}>
                <td className={tdClass}>{row.noteNumber}</td>
                <td className={tdClass}>{row.noteDate}</td>
                <td className={tdClass}>
                  {row.noteType === "C" ? "Credit" : "Debit"}
                </td>
                <td className={tdClass}>
                  {row.originalInvoiceNumber ?? "—"}
                </td>
                <td className={tdClass}>
                  {row.buyerName ?? row.buyerGstin ?? "—"}
                </td>
                <td className={tdNum}>{formatInr(row.noteValue)}</td>
                <td className={tdNum}>{formatInr(taxable)}</td>
                <td className={tdNum}>{formatInr(tax)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

export function GstHsnTable({ rows }: { rows: PharmacyGstr1["hsn"] }) {
  return (
    <Section
      title="HSN summary"
      note="One HSN at two different rates stays two rows — collapsing them would misstate the return."
      count={rows.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>HSN</th>
            <th className={thClass}>Description</th>
            <th className={thClass}>UQC</th>
            <th className={thNum}>Qty</th>
            <th className={thNum}>Rate</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>IGST</th>
            <th className={thNum}>CGST</th>
            <th className={thNum}>SGST</th>
            <th className={thNum}>Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.hsnCode}-${row.ratePercent}`} className={trClass}>
              <td className={tdClass}>{row.hsnCode}</td>
              <td className={tdClass}>{row.description ?? "—"}</td>
              <td className={tdClass}>{row.uqc}</td>
              <td className={tdNum}>{row.totalQty.toLocaleString("en-IN")}</td>
              <td className={tdNum}>{row.ratePercent}%</td>
              <td className={tdNum}>{formatInr(row.taxableValue)}</td>
              <td className={tdNum}>{formatInr(row.igst)}</td>
              <td className={tdNum}>{formatInr(row.cgst)}</td>
              <td className={tdNum}>{formatInr(row.sgst)}</td>
              <td className={tdNum}>{formatInr(row.totalValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

export function GstDocumentSeriesTable({
  rows,
}: {
  rows: PharmacyGstr1["documents"];
}) {
  return (
    <Section
      title="Document series"
      note="What the auditor checks for gaps. A cancelled invoice still occupies its serial, so it is counted here even though it carries no value above."
      count={rows.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Nature of document</th>
            <th className={thClass}>From</th>
            <th className={thClass}>To</th>
            <th className={thNum}>Total</th>
            <th className={thNum}>Cancelled</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={`${row.natureOfDocument}-${row.fromSerial}`}
              className={trClass}
            >
              <td className={tdClass}>{row.natureOfDocument}</td>
              <td className={tdClass}>{row.fromSerial}</td>
              <td className={tdClass}>{row.toSerial}</td>
              <td className={tdNum}>{row.totalNumber}</td>
              <td className={tdNum}>{row.cancelled}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

export function Gstr3bPanel({ summary }: { summary: PharmacyGstr3b }) {
  const blocks: Array<{
    box: string;
    title: string;
    note: string;
    figures: Array<[string, number]>;
  }> = [
    {
      box: "3.1(a)",
      title: "Outward taxable supplies",
      note: "Net of credit notes — a return that ignored them would overstate what the clinic owes.",
      figures: [
        ["Taxable value", summary.outwardTaxable.taxableValue],
        ["IGST", summary.outwardTaxable.igst],
        ["CGST", summary.outwardTaxable.cgst],
        ["SGST", summary.outwardTaxable.sgst],
        ["Cess", summary.outwardTaxable.cess],
      ],
    },
    {
      box: "3.1(c)",
      title: "Nil-rated and exempt",
      note: "Separated because it belongs on its own line of the form.",
      figures: [["Taxable value", summary.outwardNilRatedExempt.taxableValue]],
    },
    {
      box: "4(A)(5)",
      title: "Eligible input credit",
      note: "From the period's purchases.",
      figures: [
        ["IGST", summary.eligibleItc.igst],
        ["CGST", summary.eligibleItc.cgst],
        ["SGST", summary.eligibleItc.sgst],
        ["Cess", summary.eligibleItc.cess],
      ],
    },
    {
      box: "Net",
      title: "Payable after input credit",
      note: "Never negative — unused credit carries forward rather than becoming a refund here.",
      figures: [
        ["IGST", summary.netPayable.igst],
        ["CGST", summary.netPayable.cgst],
        ["SGST", summary.netPayable.sgst],
        ["Cess", summary.netPayable.cess],
      ],
    },
  ];

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {blocks.map((block) => (
        <div
          key={block.box}
          className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4"
        >
          <div className="flex items-baseline gap-2">
            <span className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
              {block.box}
            </span>
            <h3
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {block.title}
            </h3>
          </div>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
            {block.note}
          </p>
          <dl className="mt-3 space-y-1">
            {block.figures.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt className="text-xs text-gray-500 dark:text-zinc-400">
                  {label}
                </dt>
                <dd className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
                  {formatInr(value)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function PurchaseRegisterTable({
  register,
}: {
  register: PharmacyPurchaseRegister;
}) {
  return (
    <Section
      title="Purchase register"
      note="Sorted by supplier GSTIN then invoice number — the order GSTR-2B arrives in, so a line-by-line comparison is not manual work."
      count={register.rows.length}
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Supplier</th>
            <th className={thClass}>GSTIN</th>
            <th className={thClass}>Invoice</th>
            <th className={thClass}>Date</th>
            <th className={thNum}>Taxable</th>
            <th className={thNum}>IGST</th>
            <th className={thNum}>CGST</th>
            <th className={thNum}>SGST</th>
            <th className={thNum}>Total</th>
          </tr>
        </thead>
        <tbody>
          {register.rows.map((row, index) => (
            <tr
              key={`${row.supplierGstin ?? "none"}-${row.invoiceNumber ?? index}`}
              className={trClass}
            >
              <td className={tdClass}>{row.supplierName}</td>
              <td className={tdClass}>{row.supplierGstin ?? "—"}</td>
              <td className={tdClass}>{row.invoiceNumber ?? "—"}</td>
              <td className={tdClass}>{row.invoiceDate ?? "—"}</td>
              <td className={tdNum}>{formatInr(row.taxableValue)}</td>
              <td className={tdNum}>{formatInr(row.igst)}</td>
              <td className={tdNum}>{formatInr(row.cgst)}</td>
              <td className={tdNum}>{formatInr(row.sgst)}</td>
              <td className={tdNum}>{formatInr(row.totalAmount)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900">
            <td className={tdClass} colSpan={4} style={{ fontWeight: 600 }}>
              Total
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(register.totals.taxableValue)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(register.totals.igst)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(register.totals.cgst)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(register.totals.sgst)}
            </td>
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(register.totals.totalAmount)}
            </td>
          </tr>
        </tbody>
      </table>
    </Section>
  );
}

export function GstSectionEmptyState({ label }: { label: string }) {
  return (
    <div className="text-center py-12">
      <FileSpreadsheet className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        Could not build {label} for this period
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        Choose a different period, or check that a GST profile exists
      </p>
    </div>
  );
}
