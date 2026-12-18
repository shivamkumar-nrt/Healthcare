import type { BillDetail, BillingSummary, ChargeLine } from "../../../../services/ipd-billing.service.ts";

/** ₹1,23,456.50 — whole rupees without a decimal part. */
export function formatMoney(value: number): string {
  const abs = Math.abs(value);
  const text = abs.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${value < 0 ? "-" : ""}₹${text}`;
}

export const CHARGE_TYPE_LABELS: Record<string, string> = {
  Bed: "Bed",
  DoctorVisit: "Doctor visits",
  Nursing: "Nursing",
  Procedure: "Procedures",
  Lab: "Lab",
  Radiology: "Radiology",
  Pharmacy: "Medicines and supplies",
  Consumable: "Consumables",
  Other: "Other",
  Package: "Package",
  PackageCover: "Covered by the package",
};

const TYPE_ORDER = ["Package", "Bed", "DoctorVisit", "Nursing", "Procedure", "Lab", "Radiology", "Pharmacy", "Consumable", "Other", "PackageCover"];

/** Charges grouped by type, in the order a bill reads, each group with its net. */
export function groupCharges(charges: ChargeLine[]): { type: string; label: string; total: number; lines: ChargeLine[] }[] {
  const groups = new Map<string, ChargeLine[]>();
  for (const line of charges) groups.set(line.chargeType, [...(groups.get(line.chargeType) ?? []), line]);
  return [...groups.entries()]
    .sort((a, b) => TYPE_ORDER.indexOf(a[0]) - TYPE_ORDER.indexOf(b[0]))
    .map(([type, lines]) => ({
      type,
      label: CHARGE_TYPE_LABELS[type] ?? type,
      total: Math.round(lines.reduce((sum, l) => sum + l.total, 0) * 100) / 100,
      lines,
    }));
}

/** What the patient still owes (positive) or is owed back (negative), in words. */
export function describeBalance(summary: Pick<BillingSummary, "balance">): { text: string; tone: "owed" | "credit" | "clear" } {
  if (summary.balance > 0.004) return { text: `${formatMoney(summary.balance)} to pay`, tone: "owed" };
  if (summary.balance < -0.004) return { text: `${formatMoney(-summary.balance)} in credit`, tone: "credit" };
  return { text: "Nothing owed", tone: "clear" };
}

/**
 * What the issue-bill button should do. Before discharge an interim bill needs
 * something new to bill. After discharge the final bill can always be issued,
 * even at ₹0 when interim bills already cover every charge, because it is
 * what closes the account.
 */
export function issueBillState(
  summary: Pick<BillingSummary, "unbilledTotal" | "charges">,
  isDischarged: boolean,
): { billType: "Interim" | "Final"; enabled: boolean; closingOnly: boolean } {
  const nothingNew = summary.unbilledTotal === 0 && !summary.charges.some((c) => c.status === "Posted");
  if (isDischarged) return { billType: "Final", enabled: true, closingOnly: nothingNew };
  return { billType: "Interim", enabled: !nothingNew, closingOnly: false };
}

/** Can this line be reversed by hand? Only a manual, unbilled, un-reversed charge. */
export function canReverse(line: ChargeLine): boolean {
  return line.isManual && !line.isReversal && !line.isReversed && line.status === "Posted";
}

export function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

/** BR-10.5: the company a bill is addressed to, with the patient as beneficiary. */
function billToBlock(bill: BillDetail): string {
  if (bill.payerType !== "Corporate") return "";
  return `<div class="billto"><b>Bill to:</b> ${escapeHtml(bill.billToName)}${
    bill.billToGstin ? ` · GSTIN ${escapeHtml(bill.billToGstin)}` : ""
  }${bill.billToAddress ? `<br>${escapeHtml(bill.billToAddress)}` : ""}<br>Employee ${escapeHtml(bill.employeeId)}${
    bill.authorisationRef ? ` · Authorisation ${escapeHtml(bill.authorisationRef)}` : ""
  }</div>`;
}

/** BR-10.5: who pays what on a company bill. */
function splitRows(bill: BillDetail): string {
  if (bill.payerType !== "Corporate") return "";
  return `<tr><td>Company share${bill.corporateDueDate ? ` (due ${escapeHtml(bill.corporateDueDate)})` : ""}</td><td class="num">${escapeHtml(formatMoney(bill.corporateShare))}</td></tr>
<tr><td>Company still owes</td><td class="num">${escapeHtml(formatMoney(bill.corporateDue))}</td></tr>
<tr><td>Patient share</td><td class="num">${escapeHtml(formatMoney(bill.patientShare))}</td></tr>
<tr><td>Patient still owes</td><td class="num">${escapeHtml(formatMoney(bill.patientDue))}</td></tr>`;
}

/**
 * A bill as a printable page. Every value is escaped: names, descriptions and
 * reasons are typed by people and must never become markup.
 */
export function buildBillHtml(bill: BillDetail): string {
  const rows = groupCharges(bill.lines)
    .map(
      (group) =>
        `<tr class="group"><td colspan="6">${escapeHtml(group.label)}</td><td class="num">${escapeHtml(formatMoney(group.total))}</td></tr>` +
        group.lines
          .map(
            (l) =>
              `<tr><td>${escapeHtml(l.serviceDate)}</td><td colspan="2">${escapeHtml(l.description)}</td><td class="num">${escapeHtml(l.qty)}</td><td class="num">${escapeHtml(formatMoney(l.rate))}</td><td class="num">${escapeHtml(l.gstPercent)}%</td><td class="num">${escapeHtml(formatMoney(l.total))}</td></tr>`,
          )
          .join(""),
    )
    .join("");
  const payments = bill.payments
    .map(
      (p) =>
        `<tr><td>${escapeHtml(day(p.receivedAt))}</td><td colspan="2">${escapeHtml(p.method)}${p.reference ? ` · ${escapeHtml(p.reference)}` : ""}</td><td colspan="3">Receipt ${escapeHtml(p.receiptNumber)}${p.payer === "Corporate" ? " · paid by the company" : ""}</td><td class="num">${escapeHtml(formatMoney(p.amount))}</td></tr>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(bill.billNumber)}</title>
<style>
body{font:13px/1.45 system-ui,sans-serif;color:#111;margin:24px}
h1{font-size:20px;margin:0}h2{font-size:14px;margin:18px 0 6px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;margin:12px 0}
table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd;text-align:left}
th{font-size:11px;text-transform:uppercase;color:#555}.num{text-align:right;white-space:nowrap}
.group td{background:#f3f3f3;font-weight:600}.totals td{border:0}.big td{font-size:15px;font-weight:700}
.void{color:#b00020;font-weight:700;font-size:16px;margin:8px 0}
.billto{border:1px solid #ccc;padding:8px 10px;margin:12px 0;border-radius:4px}
@media print{body{margin:8mm}}
</style></head><body>
<h1>${bill.billType === "Final" ? "Final bill" : "Interim bill"} ${escapeHtml(bill.billNumber)}</h1>
${bill.status === "Cancelled" ? `<div class="void">CANCELLED${bill.cancelReason ? ` · ${escapeHtml(bill.cancelReason)}` : ""}</div>` : ""}
${billToBlock(bill)}<div class="meta">
<div><b>Patient:</b> ${escapeHtml(bill.patientName)}${bill.patientUhid ? ` (${escapeHtml(bill.patientUhid)})` : ""}</div>
<div><b>Admission:</b> ${escapeHtml(bill.admissionNumber)}</div>
<div><b>Ward / bed:</b> ${escapeHtml(bill.ward)} / ${escapeHtml(bill.bedNumber)}</div>
<div><b>Doctor:</b> ${escapeHtml(bill.doctorName)}</div>
<div><b>Admitted:</b> ${escapeHtml(day(bill.admittedOn))}</div>
<div><b>${bill.dischargedOn ? "Discharged" : "Billed up to"}:</b> ${escapeHtml(bill.dischargedOn ? day(bill.dischargedOn) : bill.periodTo)}</div>
<div><b>Period:</b> ${escapeHtml(bill.periodFrom)} to ${escapeHtml(bill.periodTo)}</div>
<div><b>Issued:</b> ${escapeHtml(day(bill.issuedAt))} by ${escapeHtml(bill.issuedByName)}</div>
</div>
<table><thead><tr><th>Date</th><th colspan="2">Description</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">GST</th><th class="num">Amount</th></tr></thead><tbody>${rows || `<tr><td colspan="7">Every charge for this stay is on an earlier bill. This bill closes the account.</td></tr>`}</tbody></table>
<table class="totals" style="margin-top:12px;width:50%;margin-left:auto">
<tr><td>Subtotal</td><td class="num">${escapeHtml(formatMoney(bill.subtotal))}</td></tr>
<tr><td>GST</td><td class="num">${escapeHtml(formatMoney(bill.taxTotal))}</td></tr>
${bill.discountAmount > 0 ? `<tr><td>Discount${bill.discountReason ? ` (${escapeHtml(bill.discountReason)})` : ""}</td><td class="num">-${escapeHtml(formatMoney(bill.discountAmount))}</td></tr>` : ""}
<tr class="big"><td>Net payable</td><td class="num">${escapeHtml(formatMoney(bill.netAmount))}</td></tr>
<tr><td>Paid</td><td class="num">${escapeHtml(formatMoney(bill.paid))}</td></tr>
<tr class="big"><td>Due</td><td class="num">${escapeHtml(formatMoney(bill.due))}</td></tr>
${splitRows(bill)}</table>
${payments ? `<h2>Payments</h2><table><tbody>${payments}</tbody></table>` : ""}
</body></html>`;
}
