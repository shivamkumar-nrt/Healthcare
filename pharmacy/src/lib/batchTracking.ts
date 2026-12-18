/**
 * Batch tracking: one batch followed from the supplier's bill, through every
 * stock movement, to the patients and departments that received it.
 *
 * Shapes of the three existing endpoints the screen reads, and the small
 * decisions about them that are worth a test. No React here.
 */

import type { BatchRegisterRow } from './pharmacyApi';

/**
 * A row of `GET pharmacy/batches`. The register sends who supplied the batch
 * and on which bill; the shared row type predates those fields.
 */
export interface BatchTrackingRow extends BatchRegisterRow {
  supplierId?: string | null;
  supplierName?: string | null;
  supplierInvoiceNo?: string | null;
  receivedAt?: string | null;
}

/** A row of `GET pharmacy/stock-transactions`. */
export interface StockMovement {
  id: string;
  code: string;
  type: string;
  quantity: number;
  previousStock: number;
  newStock: number;
  /** What `quantity` and the stock figures count ("Tablet"). */
  salesUnitLabel?: string | null;
  /** Loose units in one pack (1 when the item has no pack). */
  unitsPerPurchaseUnit?: number;
  /** The pack ("Strip"). */
  purchaseUnitLabel?: string | null;
  batchNo: string | null;
  pharmacyName: string | null;
  warehouseName: string | null;
  referenceType: string | null;
  referenceCode: string | null;
  reason: string | null;
  transactionDate: string;
}

export interface TracePatientLine {
  saleId: string;
  invoiceNumber: string | null;
  soldOn: string | null;
  patientId: string | null;
  patientName: string | null;
  mobile: string | null;
  qty: number;
}

export interface TraceInternalUse {
  consumptionId: string;
  departmentStore: string | null;
  procedureRecordId: string | null;
  qty: number;
  consumedAt: string | null;
}

/** `GET pharmacy/recall/trace?batchId=` */
export interface BatchTrace {
  patients: TracePatientLine[];
  internalUse: TraceInternalUse[];
  summary: { dispensedToPatients: number; consumedInternally: number; stillOnHand: number };
}

/**
 * The batch to open without a click: the only result, or the one whose number
 * is exactly what was typed. When one batch number exists under two items the
 * operator chooses - guessing would show one item's recall as the other's.
 */
export function pickBatch<T extends Pick<BatchRegisterRow, 'batchNo'>>(
  rows: readonly T[],
  term: string,
): T | null {
  if (rows.length === 1) return rows[0];
  const wanted = term.trim().toLowerCase();
  if (!wanted) return null;
  const exact = rows.filter((row) => row.batchNo.trim().toLowerCase() === wanted);
  return exact.length === 1 ? exact[0] : null;
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Units in (+) or out (-) of the location a movement was posted at. The
 * balance before and after is what the ledger records; the bare quantity is
 * unsigned, so it is only the fallback.
 */
export function movementDelta(entry: Pick<StockMovement, 'quantity' | 'previousStock' | 'newStock'>): number {
  const before = Number(entry.previousStock);
  const after = Number(entry.newStock);
  if (Number.isFinite(before) && Number.isFinite(after)) return after - before;
  return num(entry.quantity);
}

/** Where a movement happened: a counter, else the warehouse. */
export function movementLocation(entry: Pick<StockMovement, 'pharmacyName' | 'warehouseName'>): string {
  return entry.pharmacyName || entry.warehouseName || '—';
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
    : [];
}

/**
 * The trace as the screen uses it, whatever arrived. Quantities can come back
 * as numeric strings, and a missing list is an empty one - a recall screen
 * that crashes on a partial answer is worse than one that shows what it has.
 * Null when there is no answer at all.
 */
export function normaliseTrace(raw: unknown): BatchTrace | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const summary = (data.summary && typeof data.summary === 'object'
    ? data.summary
    : {}) as Record<string, unknown>;
  const patients = rows(data.patients).map((row) => ({
    saleId: String(row.saleId ?? ''),
    invoiceNumber: text(row.invoiceNumber),
    soldOn: text(row.soldOn),
    patientId: text(row.patientId),
    patientName: text(row.patientName),
    mobile: text(row.mobile),
    qty: num(row.qty),
  }));
  const internalUse = rows(data.internalUse).map((row) => ({
    consumptionId: String(row.consumptionId ?? ''),
    departmentStore: text(row.departmentStore),
    procedureRecordId: text(row.procedureRecordId),
    qty: num(row.qty),
    consumedAt: text(row.consumedAt),
  }));
  return {
    patients,
    internalUse,
    summary: {
      // The server's own totals when it sent them; otherwise the lines' sum.
      dispensedToPatients:
        summary.dispensedToPatients !== undefined
          ? num(summary.dispensedToPatients)
          : patients.reduce((sum, line) => sum + line.qty, 0),
      consumedInternally:
        summary.consumedInternally !== undefined
          ? num(summary.consumedInternally)
          : internalUse.reduce((sum, line) => sum + line.qty, 0),
      stillOnHand: num(summary.stillOnHand),
    },
  };
}
