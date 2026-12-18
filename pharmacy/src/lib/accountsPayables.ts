/**
 * The Supplier Ledger screen's arithmetic, React-free for `node --test`.
 */

import { toNumber } from './format';
import { round2 } from './accountsBooks';
import type {
  AccountLedger,
  DueSchedule,
  DueScheduleSupplier,
  PayablesAgeing,
  SupplierAgeing,
  SupplierOption,
  SupplierStatement,
} from './api/accountsApi';

/**
 * Every supplier the screen can offer, from wherever the role may read one.
 *
 * The supplier directory (`suppliers/options`) now takes the accounting grant
 * as well as stock or purchase, so it is the main source. Party ledgers and
 * the payables ageing are still merged in as a fallback: they name suppliers
 * the active-only directory leaves out, and keep the picker usable if the
 * directory read fails. One entry per supplier id, by name.
 */
export function mergeSupplierOptions(
  ...sources: ReadonlyArray<ReadonlyArray<SupplierOption>>
): SupplierOption[] {
  const byId = new Map<string, SupplierOption>();
  for (const source of sources) {
    for (const option of source) {
      if (!option?.id || byId.has(option.id)) continue;
      byId.set(option.id, { id: option.id, name: option.name || 'Unnamed supplier', code: option.code ?? null });
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' }));
}

/** Supplier ledgers in the chart of accounts, as picker options. */
export function suppliersFromLedgers(ledgers: readonly AccountLedger[]): SupplierOption[] {
  return ledgers
    .filter((ledger) => ledger.supplierId)
    .map((ledger) => ({
      id: ledger.supplierId as string,
      name: ledger.supplierName ?? ledger.name,
      code: ledger.code,
    }));
}

export function suppliersFromAgeing(ageing: PayablesAgeing | null | undefined): SupplierOption[] {
  return (ageing?.suppliers ?? []).map((row) => ({ id: row.supplierId, name: row.supplierName }));
}

export interface StatementSummary {
  opening: number;
  billed: number;
  paid: number;
  debitNotes: number;
  closing: number;
}

/**
 * The statement's headline figures. Payments and debit notes both reduce what
 * is owed, but they are different conversations with the supplier - money
 * sent versus stock sent back - so they are counted apart.
 */
export function statementSummary(statement: SupplierStatement | null | undefined): StatementSummary {
  const rows = statement?.rows ?? [];
  const sumDebit = (kind: string) =>
    round2(rows.filter((row) => row.kind === kind).reduce((sum, row) => sum + toNumber(row.debit), 0));
  return {
    opening: round2(toNumber(statement?.openingBalance)),
    billed: round2(toNumber(statement?.totalCredit)),
    paid: sumDebit('Payment'),
    debitNotes: sumDebit('Debit Note'),
    closing: round2(toNumber(statement?.closingBalance)),
  };
}

/** One supplier's ageing row, or `null` when nothing is outstanding. */
export function ageingFor(
  ageing: PayablesAgeing | null | undefined,
  supplierId: string | null,
): SupplierAgeing | null {
  if (!supplierId) return null;
  return ageing?.suppliers.find((row) => row.supplierId === supplierId) ?? null;
}

/**
 * The due schedule narrowed to one supplier, with totals recomputed from what
 * is left. The API plans for the whole clinic and takes no supplier filter.
 */
export function dueScheduleFor(
  schedule: DueSchedule | null | undefined,
  supplierId: string | null,
): { suppliers: DueScheduleSupplier[]; totals: DueSchedule['totals'] } {
  const suppliers = (schedule?.suppliers ?? []).filter(
    (row) => !supplierId || row.supplierId === supplierId,
  );
  if (!supplierId && schedule) return { suppliers, totals: schedule.totals };
  return {
    suppliers,
    totals: suppliers.reduce(
      (total, row) => ({
        dueWithinHorizon: round2(total.dueWithinHorizon + toNumber(row.dueWithinHorizon)),
        overdue: round2(total.overdue + toNumber(row.overdue)),
        availableCredit: round2(total.availableCredit + toNumber(row.availableCredit)),
        cashRequired: round2(total.cashRequired + toNumber(row.cashRequired)),
      }),
      { dueWithinHorizon: 0, overdue: 0, availableCredit: 0, cashRequired: 0 },
    ),
  };
}

/**
 * The first day of the Indian financial year a date falls in - 1 April. A
 * supplier statement opens there by default, because that is the period the
 * supplier's own ledger runs over.
 */
export function financialYearStartIso(isoDate: string): string {
  const [year, month] = isoDate.split('-').map(Number);
  if (!year || !month) return isoDate;
  return `${month >= 4 ? year : year - 1}-04-01`;
}
