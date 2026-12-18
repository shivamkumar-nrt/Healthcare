/**
 * One mobile number can carry a whole family. Kept in step with the API's
 * list (`common/constants/family-relations.ts`), which validates it.
 */
export const FAMILY_RELATIONS = [
  "Self",
  "Spouse",
  "Child",
  "Parent",
  "Sibling",
  "Grandparent",
  "Grandchild",
  "Other",
] as const;

/** Registering on a number: what reception chose about the family on it. */
export interface FamilyDecision {
  registerAsFamilyMember: boolean;
  familyRelation: string;
}

export const EMPTY_FAMILY_DECISION: FamilyDecision = {
  registerAsFamilyMember: false,
  familyRelation: "",
};

/**
 * Why a registration on this number cannot be saved yet, or null when it can:
 * a number the clinic already has needs reception to pick the existing patient
 * or say this is a new family member, and a new member needs a relation.
 */
export function familyDecisionError(
  members: readonly unknown[],
  decision: FamilyDecision,
): string | null {
  if (members.length === 0) {
    return null;
  }
  if (!decision.registerAsFamilyMember) {
    return "This number is already registered. Select the existing patient, or register a new family member.";
  }
  if (!decision.familyRelation) {
    return "Choose how the new member is related.";
  }
  return null;
}
