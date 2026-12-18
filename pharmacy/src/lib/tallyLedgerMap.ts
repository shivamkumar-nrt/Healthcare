/**
 * The ledger-map fields the Tally screen lets the accountant rename.
 *
 * One entry per key of the backend's `TallyLedgerMap` (pharmacy.tally.ts)
 * except `salesByRate`, which has its own per-rate section. Kept out of the
 * component so a test can hold it to the type: a key the backend posts to but
 * this list forgets is a ledger the accountant cannot rename, and the import
 * then creates a ledger nobody asked for.
 */

import type { TallyLedgerMap } from './pharmacyApi';

export type TallyFlatLedgerKey = keyof Omit<TallyLedgerMap, 'salesByRate'>;

export const TALLY_LEDGER_FIELDS: ReadonlyArray<{ key: TallyFlatLedgerKey; label: string; hint?: string }> = [
  { key: 'defaultSalesLedger', label: 'Sales (default)' },
  { key: 'purchaseLedger', label: 'Purchases' },
  { key: 'outputCgst', label: 'Output CGST' },
  { key: 'outputSgst', label: 'Output SGST' },
  { key: 'outputIgst', label: 'Output IGST' },
  { key: 'outputCess', label: 'Output cess' },
  { key: 'inputCgst', label: 'Input CGST' },
  { key: 'inputSgst', label: 'Input SGST' },
  { key: 'inputIgst', label: 'Input IGST' },
  { key: 'inputCess', label: 'Input cess' },
  { key: 'roundOff', label: 'Round off' },
  { key: 'deliveryIncomeLedger', label: 'Delivery charges' },
  {
    key: 'discountLedger',
    label: 'Discount allowed',
    hint: 'Not posted: bill discounts are already taken off the taxable value.',
  },
  { key: 'cashLedger', label: 'Cash in hand' },
  { key: 'cardLedger', label: 'Card settlement' },
  { key: 'upiLedger', label: 'UPI' },
  { key: 'gatewayLedger', label: 'Payment gateway' },
  { key: 'patientAdvanceLedger', label: 'Patient advances' },
  { key: 'writeOffLedger', label: 'Stock written off' },
  { key: 'sundryCreditorsGroup', label: 'Sundry creditors group' },
  { key: 'sundryDebtorsGroup', label: 'Sundry debtors group' },
];
