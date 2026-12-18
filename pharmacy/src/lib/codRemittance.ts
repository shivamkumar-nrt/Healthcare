/**
 * The rules behind the "COD remittances" tab on Shipping, kept free of React
 * so `node --test` can load them: what a remittance entry must hold before it
 * is sent, what it adds up to, and the payload it becomes.
 *
 * The server is the authority (backend pharmacy.cod-remittance.ts refuses
 * anything these let through); these mirror it so a clerk keying a courier
 * statement sees every problem before the round trip.
 */

import type { CodOutstandingRow, CodRemittanceInput, CodRemittanceMode, CodRemittanceStatus } from './api/shippingApi';

export interface CodRemittanceDraft {
  remittanceRef: string;
  /** YYYY-MM-DD: the day the money reached the bank. */
  remittedOn: string;
  mode: CodRemittanceMode;
  notes: string;
  /** Parcels ticked for this remittance. */
  selected: Record<string, boolean>;
  /** What the courier paid per parcel, as typed. Blank means its full remittable amount. */
  amounts: Record<string, string>;
}

export function emptyCodRemittanceDraft(today: string): CodRemittanceDraft {
  return { remittanceRef: '', remittedOn: today, mode: 'NEFT', notes: '', selected: {}, amounts: {} };
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The amount entered for a parcel, or its full remittable amount when left blank. */
export function enteredAmount(draft: CodRemittanceDraft, row: CodOutstandingRow): number | null {
  const typed = (draft.amounts[row.deliveryId] ?? '').trim();
  if (!typed) return round2(row.remittable);
  if (!/^\d+(\.\d{1,2})?$/.test(typed)) return null;
  return round2(Number(typed));
}

export interface CodRemittanceTotals {
  parcels: number;
  codTotal: number;
  remitted: number;
  shortfall: number;
}

export function codRemittanceTotals(draft: CodRemittanceDraft, rows: readonly CodOutstandingRow[]): CodRemittanceTotals {
  let parcels = 0;
  let codTotal = 0;
  let remitted = 0;
  for (const row of rows) {
    if (!draft.selected[row.deliveryId]) continue;
    parcels += 1;
    codTotal += row.codAmount;
    remitted += enteredAmount(draft, row) ?? 0;
  }
  return {
    parcels,
    codTotal: round2(codTotal),
    remitted: round2(remitted),
    shortfall: round2(Math.max(0, codTotal - remitted)),
  };
}

/**
 * Every problem with the entry, keyed by field (`remittanceRef`, `remittedOn`,
 * `lines`) or by delivery id for a parcel's amount. Empty means it may be sent.
 */
export function codRemittanceProblems(
  draft: CodRemittanceDraft,
  rows: readonly CodOutstandingRow[],
  today: string,
): Record<string, string> {
  const problems: Record<string, string> = {};
  const ref = draft.remittanceRef.trim();
  if (ref.length < 3) problems.remittanceRef = 'Enter the UTR or the courier’s remittance reference.';
  else if (ref.length > 80) problems.remittanceRef = 'The reference is too long (80 characters at most).';

  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.remittedOn)) problems.remittedOn = 'Enter the day the money reached the bank.';
  else if (draft.remittedOn > today) problems.remittedOn = 'The remittance date cannot be in the future.';

  const chosen = rows.filter((row) => draft.selected[row.deliveryId]);
  if (!chosen.length) problems.lines = 'Tick the parcels this remittance covers.';

  for (const row of chosen) {
    const amount = enteredAmount(draft, row);
    if (amount === null) {
      problems[row.deliveryId] = 'Enter an amount in rupees, up to two decimals.';
    } else if (amount > row.remittable) {
      problems[row.deliveryId] =
        row.remittable < row.codAmount
          ? `At most ${row.remittable.toFixed(2)}: that is all the bill still owes.`
          : `At most ${row.codAmount.toFixed(2)}, the parcel’s COD.`;
    }
  }
  if (chosen.length && !problems.lines && codRemittanceTotals(draft, rows).remitted <= 0) {
    problems.lines = 'Nothing was remitted. Enter what the courier paid for at least one parcel.';
  }
  return problems;
}

export function codRemittancePayload(
  courierId: string,
  draft: CodRemittanceDraft,
  rows: readonly CodOutstandingRow[],
): CodRemittanceInput {
  return {
    courierId,
    remittanceRef: draft.remittanceRef.trim(),
    remittedOn: draft.remittedOn,
    mode: draft.mode,
    notes: draft.notes.trim() || undefined,
    lines: rows
      .filter((row) => draft.selected[row.deliveryId])
      .map((row) => ({ deliveryId: row.deliveryId, amountRemitted: enteredAmount(draft, row) ?? 0 })),
  };
}

/** Chip classes for a remittance's status. */
export function codRemittanceStatusTone(status: CodRemittanceStatus): string {
  return status === 'Settled'
    ? 'bg-success/15 text-success-emphasis border-success/40'
    : 'bg-warning/15 text-warning-emphasis border-warning/40';
}

/** How long the courier has been holding the cash, in words. */
export function codAgeLabel(days: number): string {
  if (days <= 0) return 'today';
  return days === 1 ? '1 day' : `${days} days`;
}
