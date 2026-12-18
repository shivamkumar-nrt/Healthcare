/**
 * GST on a patient bill, line by line (04-11-2026) — the same arithmetic as
 * the server's `computeInvoiceTax` (backend/src/modules-tenant/billing/
 * invoice-tax.ts), so the bill a desk is building shows what will be charged.
 *
 * The bill's discount comes off before GST, spread across the lines by their
 * amounts to the paisa; each line is then taxed at its own rate, split into
 * equal CGST and SGST halves rounded to paise. An exempt line carries none.
 * A GST-inclusive line counts at its value before GST and, undiscounted, keeps
 * its quoted price to the paisa (any odd paisa on CGST).
 */

export interface TaxableInvoiceLine {
  amount: number;
  gstPercent: number;
  taxTreatment: "taxable" | "exempt";
  /** The amount was quoted with its GST in it. */
  priceIncludesGst?: boolean;
}

export interface TaxedInvoiceLine {
  taxableAmount: number;
  gstPercent: number;
  cgstAmount: number;
  sgstAmount: number;
}

const toPaise = (value: number) => Math.round((Number(value) || 0) * 100);
const round2 = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

function spreadDiscount(amounts: number[], discountPaise: number): number[] {
  const total = amounts.reduce((sum, value) => sum + value, 0);
  if (total <= 0 || discountPaise <= 0) return amounts.map(() => 0);
  const exact = amounts.map((value) => (value * discountPaise) / total);
  const shares = exact.map(Math.floor);
  let left = discountPaise - shares.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index] += 1;
    left -= 1;
  }
  return shares;
}

export function computeInvoiceTax(
  lines: readonly TaxableInvoiceLine[],
  discount: number,
): {
  lines: TaxedInvoiceLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
} {
  const rates = lines.map((line) =>
    line.taxTreatment === "taxable" ? Math.max(0, Number(line.gstPercent) || 0) : 0,
  );
  const grosses = lines.map((line) => Math.max(0, toPaise(line.amount)));
  const amounts = lines.map((line, index) =>
    line.priceIncludesGst && rates[index] > 0
      ? grosses[index] - Math.round((grosses[index] * rates[index]) / (100 + rates[index]))
      : grosses[index],
  );
  const subtotalPaise = amounts.reduce((sum, value) => sum + value, 0);
  const discountPaise = Math.min(subtotalPaise, Math.max(0, toPaise(discount)));
  const shares = spreadDiscount(amounts, discountPaise);

  const taxed = lines.map((line, index) => {
    const taxableAmount = (amounts[index] - shares[index]) / 100;
    const rate = rates[index];
    if (line.priceIncludesGst && rate > 0 && shares[index] === 0) {
      const gstPaise = grosses[index] - amounts[index];
      const sgstPaise = Math.floor(gstPaise / 2);
      return {
        taxableAmount,
        gstPercent: rate,
        cgstAmount: (gstPaise - sgstPaise) / 100,
        sgstAmount: sgstPaise / 100,
      };
    }
    const half = rate === 0 ? 0 : round2((taxableAmount * rate) / 100 / 2);
    return {
      taxableAmount,
      gstPercent: rate,
      cgstAmount: half,
      sgstAmount: half,
    };
  });
  const taxPaise = taxed.reduce(
    (sum, line) => sum + toPaise(line.cgstAmount) + toPaise(line.sgstAmount),
    0,
  );
  return {
    lines: taxed,
    subtotal: subtotalPaise / 100,
    discount: discountPaise / 100,
    tax: taxPaise / 100,
    total: (subtotalPaise - discountPaise + taxPaise) / 100,
  };
}

/**
 * A bill's GST rows, as the printed bill shows them: CGST and SGST summed over
 * its lines, and any GST a bill from before lines were taxed held as one
 * figure, as "Tax".
 */
export function invoiceTaxRows(invoice: {
  tax: number;
  items: ReadonlyArray<{ cgstAmount?: number; sgstAmount?: number }>;
}): Array<{ label: string; amount: number }> {
  const sum = (pick: (item: { cgstAmount?: number; sgstAmount?: number }) => number) =>
    Math.round(invoice.items.reduce((total, item) => total + pick(item), 0) * 100) / 100;
  const cgst = sum((item) => item.cgstAmount ?? 0);
  const sgst = sum((item) => item.sgstAmount ?? 0);
  const other = Math.round((invoice.tax - cgst - sgst) * 100) / 100;
  return [
    ...(cgst > 0 ? [{ label: "CGST", amount: cgst }] : []),
    ...(sgst > 0 ? [{ label: "SGST", amount: sgst }] : []),
    ...(other > 0 ? [{ label: "Tax", amount: other }] : []),
  ];
}
