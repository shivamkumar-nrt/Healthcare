import type { PharmacyTaxInvoice } from "@/services/pharmacy.service";

/**
 * Two documents, not one layout at two sizes.
 *
 * 80mm thermal paper holds roughly 42 monospace characters across. A GST
 * invoice's columns — item, batch, expiry, HSN, qty, rate, discount, taxable,
 * two tax columns, total — do not fit in 42 characters at any font size that a
 * person can read. Squeezing the A4 layout onto a roll produces something
 * technically printed and practically useless.
 *
 * So the thermal receipt is its own document: one line per item, its numbers
 * stacked beneath it, and the tax stated as a summary rather than a grid. The
 * legal content is the same; the arrangement is not.
 */

export type ReceiptFormat = "A4" | "A5" | "THERMAL_80";

const esc = (value: string | null | undefined) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character] ?? character,
  );

const money = (value: number) => value.toFixed(2);

/** The annexe asks for the buyer in capitals on the printed bill. */
const shout = (value: string | null | undefined) =>
  String(value ?? "").toUpperCase();

/**
 * A roll receipt.
 *
 * `@page { margin: 0 }` and a fixed 72mm body are what stop the browser
 * treating this as a small A4 page and adding sheet margins the roll does not
 * have. Without it the receipt prints down the left third of the paper.
 */
export function buildThermalReceipt(invoice: PharmacyTaxInvoice): string {
  const lines = invoice.lines
    .map(
      (line) => `
      <div class="item">
        <div class="name">${esc(line.medicineName)}</div>
        <div class="row">
          <span>${line.qty} × ${money(line.rate)}${
            line.batchNo ? ` · ${esc(line.batchNo)}` : ""
          }</span>
          <span>${money(line.totalAmount)}</span>
        </div>
      </div>`,
    )
    .join("");

  const taxRows = invoice.isInterState
    ? `<div class="row"><span>IGST</span><span>${money(
        invoice.totals.igstAmount,
      )}</span></div>`
    : `<div class="row"><span>CGST</span><span>${money(
        invoice.totals.cgstAmount,
      )}</span></div>
       <div class="row"><span>SGST</span><span>${money(
         invoice.totals.sgstAmount,
       )}</span></div>`;

  return `<html>
  <head>
    <title>${esc(invoice.invoiceNumber ?? invoice.code)}</title>
    <style>
      @page { size: 80mm auto; margin: 0; }
      body {
        width: 72mm;
        margin: 0 auto;
        padding: 4mm 0;
        font-family: "Courier New", monospace;
        font-size: 10px;
        line-height: 1.35;
        color: #000;
      }
      .center { text-align: center; }
      .bold { font-weight: 700; }
      .rule { border-top: 1px dashed #000; margin: 4px 0; }
      .row { display: flex; justify-content: space-between; gap: 6px; }
      .item { margin-bottom: 3px; }
      .item .name { word-break: break-word; }
      .total { font-size: 12px; font-weight: 700; }
      .small { font-size: 9px; }
    </style>
  </head>
  <body>
    <div class="center bold">${esc(
      invoice.supplier.tradeName ?? invoice.supplier.legalName ?? "PHARMACY",
    )}</div>
    ${
      invoice.supplier.address
        ? `<div class="center small">${esc(invoice.supplier.address)}</div>`
        : ""
    }
    <div class="center small">GSTIN ${esc(invoice.supplier.gstin) || "—"}</div>
    ${
      invoice.supplier.drugLicenses.length
        ? `<div class="center small">DL ${esc(
            invoice.supplier.drugLicenses.join(", "),
          )}</div>`
        : ""
    }

    <div class="rule"></div>
    <div class="row small">
      <span>${esc(invoice.invoiceNumber ?? invoice.code)}</span>
      <span>${esc(invoice.invoiceDate) || ""}</span>
    </div>
    <div class="small">${shout(invoice.buyer.name)}</div>
    ${
      invoice.buyer.mobile
        ? `<div class="small">${shout(invoice.buyer.mobile)}</div>`
        : ""
    }

    <div class="rule"></div>
    ${lines}
    <div class="rule"></div>

    <div class="row"><span>Taxable</span><span>${money(
      invoice.totals.taxableValue,
    )}</span></div>
    ${
      invoice.totals.discountAmount > 0
        ? `<div class="row"><span>Discount</span><span>${money(
            invoice.totals.discountAmount,
          )}</span></div>`
        : ""
    }
    ${taxRows}
    ${
      invoice.totals.roundOffAmount !== 0
        ? `<div class="row"><span>Round off</span><span>${money(
            invoice.totals.roundOffAmount,
          )}</span></div>`
        : ""
    }
    <div class="rule"></div>
    <div class="row total"><span>TOTAL</span><span>${money(
      invoice.totals.invoiceTotal,
    )}</span></div>
    <div class="row small"><span>Paid (${esc(
      invoice.payment.method,
    )})</span><span>${money(invoice.payment.paidAmount)}</span></div>
    ${
      invoice.payment.dueAmount > 0
        ? `<div class="row small"><span>Due</span><span>${money(
            invoice.payment.dueAmount,
          )}</span></div>`
        : ""
    }

    <div class="rule"></div>
    <div class="small">${esc(invoice.totals.amountInWords)}</div>
    ${
      invoice.pharmacist.name
        ? `<div class="small">Pharmacist: ${esc(invoice.pharmacist.name)}</div>`
        : ""
    }
    ${
      invoice.isAdjusted
        ? `<div class="small">Adjusted since first issued.</div>`
        : ""
    }
    <div class="center small" style="margin-top:6px">Thank you</div>
  </body>
</html>`;
}

/**
 * Page rules for a sheet-printed invoice.
 *
 * A5 is the same document as A4 at a smaller type scale — unlike the roll,
 * the columns still fit, so splitting it into a third layout would be three
 * places to fix one bug.
 */
export function sheetPageStyle(format: ReceiptFormat): string {
  if (format === "A5") {
    return `@page { size: A5; margin: 8mm; } body { font-size: 10px; }`;
  }
  return `@page { size: A4; margin: 12mm; }`;
}
