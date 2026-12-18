/**
 * The GST side of the Accounts menu: input tax from the purchase register and
 * the Duties & Taxes ledgers, output tax from GSTR-1, and the notes that
 * reverse either. React-free so `node --test` can check the sums.
 *
 * Every figure is still read through `toNumber`. The credit-note and
 * purchase-return lists now send their amounts as numbers
 * (pharmacy.note-presenters.ts), but other responses (a refund's saved note)
 * can still be the raw entity, where Postgres numerics are strings - and
 * `"12.50" + "3.00"` is `"12.503.00"`, not a tax total. The guard is cheap.
 */

import { toNumber } from './format';
import { round2 } from './accountsBooks';
import type {
  DutiesAndTaxes,
  Gstr1,
  Gstr1CdnRow,
  GstRateRow,
  LedgerBalanceRow,
  PurchaseRegisterRow,
  PurchaseReturnNote,
  SalesCreditNote,
} from './api/accountsApi';

export interface TaxHeads {
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
}

export const NO_TAX: TaxHeads = { taxableValue: 0, cgst: 0, sgst: 0, igst: 0, cess: 0 };

/** CGST + SGST + IGST + cess. */
export function totalTax(heads: TaxHeads): number {
  return round2(heads.cgst + heads.sgst + heads.igst + heads.cess);
}

function addHeads(target: TaxHeads, row: Partial<Record<keyof TaxHeads, unknown>>, sign = 1): TaxHeads {
  return {
    taxableValue: round2(target.taxableValue + sign * toNumber(row.taxableValue)),
    cgst: round2(target.cgst + sign * toNumber(row.cgst)),
    sgst: round2(target.sgst + sign * toNumber(row.sgst)),
    igst: round2(target.igst + sign * toNumber(row.igst)),
    cess: round2(target.cess + sign * toNumber(row.cess)),
  };
}

/** The tax heads of any list of rows carrying them. */
export function sumHeads(rows: ReadonlyArray<Partial<Record<keyof TaxHeads, unknown>>>): TaxHeads {
  return rows.reduce<TaxHeads>((total, row) => addHeads(total, row), { ...NO_TAX });
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export interface SupplierInputRow extends TaxHeads {
  key: string;
  supplierName: string;
  supplierGstin: string | null;
  invoiceCount: number;
  totalAmount: number;
}

/**
 * Input tax by supplier, the way GSTR-2B is read against the books: one row
 * per GSTIN. A supplier with no GSTIN is kept separate by name - their input
 * credit is not claimable, and folding them into one "unregistered" row would
 * hide which bills to chase for a GSTIN.
 */
export function inputBySupplier(rows: readonly PurchaseRegisterRow[]): SupplierInputRow[] {
  const bySupplier = new Map<string, SupplierInputRow>();
  for (const row of rows) {
    const gstin = row.supplierGstin?.trim().toUpperCase() || null;
    const key = gstin ?? `name:${row.supplierName.trim().toLowerCase()}`;
    const existing = bySupplier.get(key) ?? {
      key,
      supplierName: row.supplierName,
      supplierGstin: gstin,
      invoiceCount: 0,
      totalAmount: 0,
      ...NO_TAX,
    };
    bySupplier.set(key, {
      ...existing,
      ...addHeads(existing, row),
      invoiceCount: existing.invoiceCount + 1,
      totalAmount: round2(existing.totalAmount + toNumber(row.totalAmount)),
    });
  }
  return [...bySupplier.values()].sort((a, b) => totalTax(b) - totalTax(a));
}

export interface DutiesSide {
  rows: LedgerBalanceRow[];
  /** Movement in the period, both sides. */
  periodDebit: number;
  periodCredit: number;
  /** Net debit at the close: positive is credit available, for an input ledger. */
  closingNetDebit: number;
}

/**
 * One side of Duties & Taxes. The API itself decides input from output by
 * the ledger's name (`buildDutiesAndTaxes`), so the same rule is used here -
 * a ledger the screen called input and the API called neither would make the
 * two totals disagree.
 */
export function dutiesSide(
  duties: Pick<DutiesAndTaxes, 'rows'> | null | undefined,
  side: 'input' | 'output',
): DutiesSide {
  const rows = (duties?.rows ?? []).filter((row) => (row.name ?? '').toLowerCase().includes(side));
  return {
    rows,
    periodDebit: round2(rows.reduce((sum, row) => sum + toNumber(row.periodDebit), 0)),
    periodCredit: round2(rows.reduce((sum, row) => sum + toNumber(row.periodCredit), 0)),
    closingNetDebit: round2(rows.reduce((sum, row) => sum + toNumber(row.closingNetDebit), 0)),
  };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

export interface OutwardInvoiceRow extends TaxHeads {
  key: string;
  kind: 'B2B';
  buyerGstin: string;
  buyerName: string | null;
  invoiceNumber: string;
  invoiceDate: string;
  invoiceValue: number;
  placeOfSupply: string | null;
  rates: string;
}

/** GSTR-1's B2B invoices, one row per invoice. */
export function outwardInvoices(gstr1: Pick<Gstr1, 'b2b'> | null | undefined): OutwardInvoiceRow[] {
  return (gstr1?.b2b ?? []).flatMap((buyer) =>
    buyer.invoices.map((invoice) => ({
      key: `${buyer.buyerGstin}|${invoice.invoiceNumber}`,
      kind: 'B2B' as const,
      buyerGstin: buyer.buyerGstin,
      buyerName: buyer.buyerName,
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.invoiceDate,
      invoiceValue: round2(toNumber(invoice.invoiceValue)),
      placeOfSupply: invoice.placeOfSupply,
      rates: invoice.items.map((item) => `${toNumber(item.ratePercent)}%`).join(', '),
      ...sumHeads(invoice.items),
    })),
  );
}

export interface RateWiseRow {
  ratePercent: number;
  /** B2B and B2C together. */
  outward: TaxHeads;
  /** Credit notes net of debit notes, as a positive reduction. */
  notes: TaxHeads;
  net: TaxHeads;
}

/**
 * Outward supply by GST rate, net of credit and debit notes.
 *
 * This is the table output tax is paid from: every rate's taxable value and
 * tax, from B2B invoices and the B2C summary alike, with a credit note
 * taking its tax back off the rate it was charged at and a debit note adding
 * to it. A note is reversed at its own rate, never pro rata.
 */
export function rateWiseOutward(
  gstr1: Pick<Gstr1, 'b2b' | 'b2cs' | 'cdnr' | 'cdnur'> | null | undefined,
): { rows: RateWiseRow[]; totals: Omit<RateWiseRow, 'ratePercent'> } {
  const byRate = new Map<number, RateWiseRow>();
  const at = (rate: number) => {
    const existing = byRate.get(rate) ?? {
      ratePercent: rate,
      outward: { ...NO_TAX },
      notes: { ...NO_TAX },
      net: { ...NO_TAX },
    };
    byRate.set(rate, existing);
    return existing;
  };

  const addOutward = (item: GstRateRow) => {
    const row = at(toNumber(item.ratePercent));
    row.outward = addHeads(row.outward, item);
  };
  for (const buyer of gstr1?.b2b ?? []) {
    for (const invoice of buyer.invoices) invoice.items.forEach(addOutward);
  }
  (gstr1?.b2cs ?? []).forEach(addOutward);

  const notes: Gstr1CdnRow[] = [...(gstr1?.cdnr ?? []), ...(gstr1?.cdnur ?? [])];
  for (const note of notes) {
    // A credit note reduces output tax; a debit note raises it.
    const sign = note.noteType === 'D' ? -1 : 1;
    for (const item of note.items) {
      const row = at(toNumber(item.ratePercent));
      row.notes = addHeads(row.notes, item, sign);
    }
  }

  const rows = [...byRate.values()]
    .map((row) => ({ ...row, net: addHeads(row.outward, row.notes, -1) }))
    .sort((a, b) => a.ratePercent - b.ratePercent);

  return {
    rows,
    totals: {
      outward: sumHeads(rows.map((row) => row.outward)),
      notes: sumHeads(rows.map((row) => row.notes)),
      net: sumHeads(rows.map((row) => row.net)),
    },
  };
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

/**
 * What is still owed to the customer on a credit note: the value, less what
 * was refunded, less what was set off against the bill's own due. The same
 * sum the API checks a refund against (`recordCreditNoteRefundWith`).
 */
export function creditNoteOutstanding(
  note: Pick<SalesCreditNote, 'totalAmount' | 'refundedAmount' | 'adjustedAgainstDueAmount'>,
): number {
  return Math.max(
    0,
    round2(
      toNumber(note.totalAmount) -
        toNumber(note.refundedAmount) -
        toNumber(note.adjustedAgainstDueAmount),
    ),
  );
}

/** What the supplier has yet to credit on a debit note. */
export function purchaseReturnOpen(note: Pick<PurchaseReturnNote, 'totalAmount' | 'settledAmount' | 'status'>): number {
  if (note.status === 'Cancelled') return 0;
  return Math.max(0, round2(toNumber(note.totalAmount) - toNumber(note.settledAmount)));
}

/** A note's tax heads, from the entity's `…Amount` columns. */
export function noteHeads(
  note: Partial<
    Record<'taxableValue' | 'cgstAmount' | 'sgstAmount' | 'igstAmount' | 'cessAmount', unknown>
  >,
): TaxHeads {
  return {
    taxableValue: round2(toNumber(note.taxableValue)),
    cgst: round2(toNumber(note.cgstAmount)),
    sgst: round2(toNumber(note.sgstAmount)),
    igst: round2(toNumber(note.igstAmount)),
    cess: round2(toNumber(note.cessAmount)),
  };
}

/** Sales credit notes, totalled: value, tax reversed, refunded and still owed. */
export function creditNoteTotals(notes: readonly SalesCreditNote[]) {
  return notes.reduce(
    (total, note) => ({
      count: total.count + 1,
      value: round2(total.value + toNumber(note.totalAmount)),
      refunded: round2(total.refunded + toNumber(note.refundedAmount)),
      outstanding: round2(total.outstanding + creditNoteOutstanding(note)),
      heads: addHeads(total.heads, noteHeads(note)),
    }),
    { count: 0, value: 0, refunded: 0, outstanding: 0, heads: { ...NO_TAX } },
  );
}

/**
 * Purchase returns, totalled. A cancelled or draft return claims nothing from
 * the supplier yet, so only Sent and Settled ones count towards input tax
 * reversed - the same rule the supplier statement applies.
 */
export function purchaseReturnTotals(notes: readonly PurchaseReturnNote[]) {
  return notes.reduce(
    (total, note) => {
      if (note.status !== 'Sent' && note.status !== 'Settled') {
        return { ...total, count: total.count + 1 };
      }
      return {
        count: total.count + 1,
        value: round2(total.value + toNumber(note.totalAmount)),
        settled: round2(total.settled + toNumber(note.settledAmount)),
        open: round2(total.open + purchaseReturnOpen(note)),
        heads: addHeads(total.heads, noteHeads(note)),
      };
    },
    { count: 0, value: 0, settled: 0, open: 0, heads: { ...NO_TAX } },
  );
}

/**
 * An HSN row as the return takes it: the HSN-level figures, without the list
 * of items behind it that the screen shows.
 */
export function hsnReturnRow<T extends { items?: unknown }>(row: T): Omit<T, 'items'> {
  const copy: Partial<T> = { ...row };
  delete copy.items;
  return copy as Omit<T, 'items'>;
}
