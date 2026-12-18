/**
 * A registered patient's loyalty points at the counter: the balance, and
 * converting points into advance — which the counter already takes as a
 * payment. Typed against `pharmacy-loyalty.controller.ts`.
 */

import { apiGet, apiPost } from './http';
import { money } from './format';

export interface LoyaltyTerms {
  enabled: boolean;
  rupeesPerPoint: number;
  pointValue: number;
  minRedeemPoints: number;
}

export interface LoyaltyStatement {
  patientId: string;
  balance: number;
  valueInRupees: number;
  terms: LoyaltyTerms;
  entries: Array<{ id: string; kind: 'earn' | 'reverse' | 'redeem'; points: number; reference: string | null; createdAt: string }>;
}

export const loyaltyApi = {
  statement(patientId: string): Promise<LoyaltyStatement> {
    return apiGet<LoyaltyStatement>(`/pharmacy/loyalty/${patientId}`);
  },
  redeem(patientId: string, points: number): Promise<LoyaltyStatement> {
    return apiPost<LoyaltyStatement>(`/pharmacy/loyalty/${patientId}/redeem`, { points });
  },
};

/** The chip for the counter, or null when there is nothing to show. */
export function loyaltyChip(statement: LoyaltyStatement | null): string | null {
  if (!statement || !statement.terms.enabled) return null;
  return `${statement.balance} point${statement.balance === 1 ? '' : 's'} · ${money(statement.valueInRupees)}`;
}

/**
 * Whether every point can be converted now, and the question to ask first.
 * Null when there is nothing convertible: off, none held, under the minimum,
 * or a point worth nothing.
 */
export function convertAllPrompt(statement: LoyaltyStatement | null): string | null {
  if (!statement || !statement.terms.enabled) return null;
  const { balance, valueInRupees, terms } = statement;
  if (balance <= 0 || balance < terms.minRedeemPoints || valueInRupees <= 0) return null;
  return `Convert ${balance} points into ${money(valueInRupees)} of advance? The patient can then pay with Advance on this bill.`;
}
