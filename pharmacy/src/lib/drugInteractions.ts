/**
 * Drug-drug interactions: the clinic's interaction master, and the check a
 * bill runs against it at the counter. Typed against
 * `pharmacy-drug-interactions.controller.ts`.
 *
 * Advice for the pharmacist, never a refusal: a Major interaction asks for a
 * confirmation before the bill is completed, and that is all.
 */

import { apiDelete, apiGet, apiPatch, apiPost, toQueryString } from './http';

export const INTERACTION_SEVERITIES = ['Major', 'Moderate', 'Minor'] as const;
export type InteractionSeverity = (typeof INTERACTION_SEVERITIES)[number];

export interface DrugInteraction {
  id: string;
  ingredientA: string;
  ingredientB: string;
  severity: InteractionSeverity;
  effect: string;
  advice: string | null;
  source: 'starter' | 'manual';
  isActive: boolean;
}

export interface FoundInteraction {
  ruleId: string;
  severity: InteractionSeverity;
  effect: string;
  advice: string | null;
  first: { medicineId: string; name: string; ingredient: string };
  second: { medicineId: string; name: string; ingredient: string };
}

export interface DrugInteractionPayload {
  ingredientA: string;
  ingredientB: string;
  severity: InteractionSeverity;
  effect: string;
  advice?: string;
  isActive?: boolean;
}

const BASE = '/pharmacy/drug-interactions';

export const drugInteractionsApi = {
  list(params: { search?: string; includeInactive?: boolean } = {}): Promise<DrugInteraction[]> {
    return apiGet<DrugInteraction[]>(`${BASE}${toQueryString(params)}`);
  },
  create(payload: DrugInteractionPayload): Promise<DrugInteraction> {
    return apiPost<DrugInteraction>(BASE, payload);
  },
  update(id: string, payload: DrugInteractionPayload): Promise<DrugInteraction> {
    return apiPatch<DrugInteraction>(`${BASE}/${id}`, payload);
  },
  remove(id: string): Promise<{ id: string }> {
    return apiDelete<{ id: string }>(`${BASE}/${id}`);
  },
  loadStarterList(): Promise<{ added: number; skipped: number }> {
    return apiPost<{ added: number; skipped: number }>(`${BASE}/starter-list`);
  },
  check(medicineIds: string[]): Promise<FoundInteraction[]> {
    return apiPost<FoundInteraction[]>(`${BASE}/check`, { medicineIds });
  },
};

/** One line for the counter: the two medicines, the severity and the effect. */
export function interactionLine(found: FoundInteraction): string {
  return `${found.severity} interaction: ${found.first.name} + ${found.second.name} — ${found.effect}`;
}

/** What to ask before completing a bill with Major interactions, or null. */
export function majorInteractionConfirm(found: readonly FoundInteraction[]): string | null {
  const major = found.filter((row) => row.severity === 'Major');
  if (major.length === 0) return null;
  const lines = major.map(
    (row) => `• ${row.first.name} + ${row.second.name}: ${row.effect}${row.advice ? ` ${row.advice}` : ''}`,
  );
  return `This bill has ${major.length === 1 ? 'a major drug interaction' : `${major.length} major drug interactions`}:\n${lines.join('\n')}\n\nComplete the bill anyway?`;
}

export type InteractionFormResult =
  | { ok: true; payload: DrugInteractionPayload }
  | { ok: false; field: 'ingredientA' | 'ingredientB' | 'effect'; error: string };

/** Check and build the payload from the master form. */
export function buildInteractionPayload(form: {
  ingredientA: string;
  ingredientB: string;
  severity: InteractionSeverity;
  effect: string;
  advice: string;
  isActive: boolean;
}): InteractionFormResult {
  const a = form.ingredientA.trim();
  const b = form.ingredientB.trim();
  if (a.length < 3) return { ok: false, field: 'ingredientA', error: 'Name the first ingredient.' };
  if (b.length < 3) return { ok: false, field: 'ingredientB', error: 'Name the second ingredient.' };
  if (a.toLowerCase() === b.toLowerCase()) {
    return { ok: false, field: 'ingredientB', error: 'An interaction needs two different ingredients.' };
  }
  if (form.effect.trim().length < 3) {
    return { ok: false, field: 'effect', error: 'Say what the interaction does.' };
  }
  return {
    ok: true,
    payload: {
      ingredientA: a,
      ingredientB: b,
      severity: form.severity,
      effect: form.effect.trim(),
      ...(form.advice.trim() ? { advice: form.advice.trim() } : {}),
      isActive: form.isActive,
    },
  };
}
