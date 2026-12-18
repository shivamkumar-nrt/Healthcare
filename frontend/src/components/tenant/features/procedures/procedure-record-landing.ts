import type { WizardStepId } from "./ProcedureRecordWizard";

/**
 * Whether the patient has a sitting before today's. The open draft is the
 * record being written now, not history, so it does not count.
 */
export function hasPreviousSessions(
  records: readonly { id: string }[],
  draftId: string | null,
): boolean {
  return records.some((entry) => entry.id !== draftId);
}

/**
 * The step the wizard opens on once the patient is loaded (04-11-2026).
 *
 * A patient with no earlier sitting has nothing for step 01 to show and
 * nothing for step 03 to carry forward, so the work starts at the
 * consultation. A deep link to a later step (plan, costs) is still honoured.
 */
export function landingStep(
  wanted: WizardStepId,
  previousSessions: boolean,
): WizardStepId {
  if (previousSessions) return wanted;
  return wanted === "sessions" || wanted === "record" ? "consult" : wanted;
}
