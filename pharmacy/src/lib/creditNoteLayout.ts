/**
 * The sales-return credit note, laid out for paper.
 *
 * A return was a numbered credit note in the Return Register with nothing to
 * hand the customer. The slip is built on the tax invoice's own model: the
 * payload is read by `buildInvoicePrintModel`, so the letterhead, buyer, line
 * and GST/HSN summaries are the same code the bill prints with, and only the
 * parts a credit note has and a bill does not (the bill it reverses, how the
 * money went back, the reason) are added here.
 */

import {
  buildInvoicePrintModel,
  invoiceDateText,
  pageRule,
  round2,
  type InvoiceJson,
  type InvoicePrintModel,
  type ModelOptions,
  type PageFormat,
  type ReceiptFormat,
} from './invoiceLayout';
import { toNumber } from './format';

type Numeric = number | string | null | undefined;

/** `GET pharmacy/credit-notes/:id/document` */
export interface CreditNoteJson {
  creditNoteId?: string;
  noteNumber?: string | null;
  noteDate?: string | null;
  financialYear?: string | null;
  issuedAt?: string | null;
  saleId?: string | null;
  originalInvoiceNumber?: string | null;
  originalInvoiceDate?: string | null;
  counterName?: string | null;
  supplier?: InvoiceJson['supplier'];
  buyer?: InvoiceJson['buyer'];
  lines?: InvoiceJson['lines'];
  hsnSummary?: InvoiceJson['hsnSummary'];
  totals?: {
    taxableValue?: Numeric;
    cgstAmount?: Numeric;
    sgstAmount?: Numeric;
    igstAmount?: Numeric;
    cessAmount?: Numeric;
    taxAmount?: Numeric;
    roundOffAmount?: Numeric;
    totalAmount?: Numeric;
  } | null;
  refund?: {
    method?: string | null;
    /** How the money paid back went, each method once (the payouts' own). */
    paidBackMethods?: string[] | null;
    refundedAmount?: Numeric;
    adjustedAgainstDueAmount?: Numeric;
    outstandingAmount?: Numeric;
  } | null;
  isInterState?: boolean;
  reason?: string | null;
  notes?: string | null;
  preparedBy?: string | null;
}

export interface CreditNotePrintModel {
  /**
   * Letterhead, buyer, lines and the GST/HSN summaries, read as a bill:
   * `reference` and `invoiceDate` are the note's own number and date.
   */
  sheet: InvoicePrintModel;
  noteNumber: string;
  /** `DD/MM/YYYY` */
  noteDate: string | null;
  originalInvoiceNumber: string | null;
  /** `DD/MM/YYYY` */
  originalInvoiceDate: string | null;
  reason: string | null;
  notes: string | null;
  preparedBy: string | null;
  totals: {
    taxable: number;
    cgst: number;
    sgst: number;
    igst: number;
    cess: number;
    totalTax: number;
    roundOff: number;
    total: number;
  };
  refund: {
    /** How the note was settled when raised, e.g. "Adjust against due". */
    method: string | null;
    /** How the money paid back went; empty when the server did not say. */
    paidBackMethods: string[];
    refunded: number;
    adjustedAgainstDue: number;
    outstanding: number;
  };
}

/** The refund method that sets the credit off against what the bill still owes. */
export const ADJUST_AGAINST_DUE = 'Adjust against due';

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
};

export function buildCreditNotePrintModel(raw: unknown, options: ModelOptions = {}): CreditNotePrintModel {
  const note = (raw ?? {}) as CreditNoteJson;
  const lines = Array.isArray(note.lines) ? note.lines : [];
  const stored = note.totals ?? {};
  const noteNumber = text(note.noteNumber) ?? '';

  const cgst = round2(stored.cgstAmount);
  const sgst = round2(stored.sgstAmount);
  const igst = round2(stored.igstAmount);
  const cess = round2(stored.cessAmount);
  const total = round2(stored.totalAmount);

  // Read as a bill so the letterhead, lines and summaries print the way the
  // invoice it reverses printed. There is no payment block: what happened to
  // the money is the note's own `refund`, set out separately below.
  const sheet = buildInvoicePrintModel(
    {
      invoiceNumber: noteNumber,
      code: noteNumber,
      invoiceDate: note.noteDate,
      financialYear: note.financialYear,
      issuedAt: note.issuedAt,
      counterName: note.counterName,
      supplier: note.supplier,
      buyer: note.buyer,
      lines,
      hsnSummary: note.hsnSummary,
      totals: {
        grossAmount: round2(lines.reduce((sum, line) => sum + toNumber(line.rate) * toNumber(line.qty), 0)),
        discountAmount: 0,
        taxableValue: stored.taxableValue,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        cessAmount: cess,
        taxAmount: stored.taxAmount,
        roundOffAmount: stored.roundOffAmount,
        invoiceTotal: total,
      },
      isInterState: Boolean(note.isInterState),
    } satisfies InvoiceJson,
    options,
  );

  const refunded = round2(note.refund?.refundedAmount);
  const adjustedAgainstDue = round2(note.refund?.adjustedAgainstDueAmount);
  const sentOutstanding = note.refund?.outstandingAmount;
  const outstanding =
    sentOutstanding === undefined || sentOutstanding === null || sentOutstanding === ''
      ? Math.max(0, round2(total - refunded - adjustedAgainstDue))
      : Math.max(0, round2(sentOutstanding));

  return {
    sheet,
    noteNumber,
    noteDate: invoiceDateText(note.noteDate),
    originalInvoiceNumber: text(note.originalInvoiceNumber),
    originalInvoiceDate: invoiceDateText(note.originalInvoiceDate),
    reason: text(note.reason),
    notes: text(note.notes),
    preparedBy: text(note.preparedBy),
    totals: {
      taxable: round2(stored.taxableValue),
      cgst,
      sgst,
      igst,
      cess,
      totalTax: stored.taxAmount === undefined || stored.taxAmount === null ? round2(cgst + sgst + igst + cess) : round2(stored.taxAmount),
      roundOff: round2(stored.roundOffAmount),
      total,
    },
    refund: {
      method: text(note.refund?.method),
      paidBackMethods: (note.refund?.paidBackMethods ?? [])
        .map((method) => text(method))
        .filter((method): method is string => method !== null),
      refunded,
      adjustedAgainstDue,
      outstanding,
    },
  };
}

/** "Against INV/2026-27/000123 dated 18/09/2026" */
export function againstInvoiceText(model: Pick<CreditNotePrintModel, 'originalInvoiceNumber' | 'originalInvoiceDate'>): string {
  if (!model.originalInvoiceNumber) return '—';
  return model.originalInvoiceDate
    ? `${model.originalInvoiceNumber} dated ${model.originalInvoiceDate}`
    : model.originalInvoiceNumber;
}

/**
 * How the credit was settled, one row per part: set off against the bill's
 * due, paid back (and how), and whatever is still owed to the customer. A
 * note settled by none of these still names its method.
 */
export function creditNoteSettlementRows(
  model: Pick<CreditNotePrintModel, 'refund'>,
): Array<{ label: string; amount: number | null }> {
  const { method, paidBackMethods, refunded, adjustedAgainstDue, outstanding } = model.refund;
  // A return set off against the due names that as its method; the rest went
  // back however its payouts say. An older note's own method is the one.
  const paidBy = paidBackMethods.length ? paidBackMethods : method && method !== ADJUST_AGAINST_DUE ? [method] : [];
  const rows: Array<{ label: string; amount: number | null }> = [];
  if (adjustedAgainstDue > 0) rows.push({ label: 'Adjusted against bill due', amount: adjustedAgainstDue });
  if (refunded > 0) {
    rows.push({
      label: paidBy.length ? `Refunded by ${paidBy.join(' + ')}` : 'Refunded',
      amount: refunded,
    });
  }
  if (outstanding > 0) rows.push({ label: 'Refund pending', amount: outstanding });
  if (rows.length === 0 && method) rows.push({ label: `Refund method: ${method}`, amount: null });
  return rows;
}

/** A file name the OS accepts: a series slash would be a folder. */
export function creditNoteFileName(noteNumber: string): string {
  return (noteNumber || 'credit-note').replace(/[\/:*?"<>|\\]+/g, '-');
}

/** The credit note's item table on a sheet. */
export type CreditNoteColumnKey =
  | 'serial'
  | 'product'
  | 'batch'
  | 'expiry'
  | 'batchExpiry'
  | 'qty'
  | 'rate'
  | 'taxable'
  | 'gstPercent'
  | 'cgst'
  | 'sgst'
  | 'igst'
  | 'gstAmount'
  | 'amount';

export interface CreditNoteColumn {
  key: CreditNoteColumnKey;
  label: string;
  align: 'left' | 'right' | 'center';
  widthMm: number;
}

/**
 * A4 has room for batch and expiry apart and the CGST/SGST split per line;
 * A5 stacks batch over expiry and gives one GST amount, the split being in
 * the GST summary beside it.
 */
export function creditNoteColumns(format: PageFormat, options: { isInterState: boolean; taxLabel: string }): CreditNoteColumn[] {
  const tax = options.taxLabel;
  const column = (key: CreditNoteColumnKey, label: string, widthMm: number, align: CreditNoteColumn['align'] = 'right') => ({
    key,
    label,
    align,
    widthMm,
  });
  if (format === 'A5') {
    return [
      column('serial', '#', 5, 'center'),
      column('product', 'Item', 38, 'left'),
      column('batchExpiry', 'Batch / Exp', 19, 'left'),
      column('qty', 'Qty', 8),
      column('rate', 'Rate', 12),
      column('taxable', 'Taxable', 14),
      column('gstPercent', `${tax}%`, 8),
      column('gstAmount', tax, 13),
      column('amount', 'Amount', 16),
    ];
  }
  return [
    column('serial', '#', 6, 'center'),
    column('product', 'Item', 50, 'left'),
    column('batch', 'Batch', 20, 'left'),
    column('expiry', 'Exp', 11, 'center'),
    column('qty', 'Qty', 9),
    column('rate', 'Rate', 14),
    column('taxable', 'Taxable', 16),
    column('gstPercent', `${tax}%`, 9),
    ...(options.isInterState
      ? [column('igst', 'IGST', 26)]
      : [column('cgst', 'CGST', 13), column('sgst', 'SGST', 13)]),
    column('amount', 'Amount', 19),
  ];
}

/**
 * The whole printable document for `printHtml`: the slip's own markup and the
 * invoice stylesheet, on the paper chosen. A roll is cut to the slip's
 * measured length, as the bill is.
 */
export function creditNoteDocumentHtml(input: {
  title: string;
  paperHtml: string;
  css: string;
  format: ReceiptFormat;
  /** The slip's height in mm, for the roll's length; ignored on A4 / A5. */
  heightMm?: number | null;
}): string {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${escapeHtml(input.title)}</title>`,
    '<style>',
    pageRule(input.format, input.format === 'THERMAL_80' ? input.heightMm : null),
    'html,body{margin:0;padding:0;background:#fff}',
    input.css,
    '</style></head><body>',
    input.paperHtml,
    '</body></html>',
  ].join('\n');
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) =>
    char === '&' ? '&amp;' : char === '<' ? '&lt;' : char === '>' ? '&gt;' : char === '"' ? '&quot;' : '&#39;',
  );
}
