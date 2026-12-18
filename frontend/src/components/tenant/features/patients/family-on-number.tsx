"use client";

import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/utils";
import {
  getPatientsOnPhone,
  type PatientOnPhone,
} from "@/services/patients.service";

import {
  EMPTY_FAMILY_DECISION,
  FAMILY_RELATIONS,
  familyDecisionError,
  type FamilyDecision,
} from "./family-on-number.helpers";

export {
  EMPTY_FAMILY_DECISION,
  FAMILY_RELATIONS,
  familyDecisionError,
  type FamilyDecision,
};

/**
 * The patients already registered here on a phone number, looked up as it is
 * typed. `phoneForApi` is the normalised number, or null while it is not yet a
 * whole number - nothing is looked up for a half-typed one.
 */
export function useFamilyOnNumber(phoneForApi: string | null) {
  // Results are kept with the number they answer, so a stale list never
  // shows against a number that has since changed or been cleared.
  const [result, setResult] = useState<{
    phone: string;
    members: PatientOnPhone[];
  } | null>(null);

  useEffect(() => {
    if (!phoneForApi) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void getPatientsOnPhone(phoneForApi)
        .then((list) => {
          if (!cancelled) setResult({ phone: phoneForApi, members: list });
        })
        .catch(() => {
          // A failed lookup must not block registration; the server still
          // refuses a number in use and names who is on it.
          if (!cancelled) setResult({ phone: phoneForApi, members: [] });
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phoneForApi]);

  const current = phoneForApi && result?.phone === phoneForApi ? result : null;
  return {
    members: current?.members ?? [],
    loading: Boolean(phoneForApi) && !current,
  };
}

/**
 * The family on a registered patient's number, them included, for the record
 * to say whose Spouse or Child they are. Empty while loading, without a phone,
 * or when the lookup fails - the record then shows the bare relation.
 */
export function useFamilyOfPatient(phone: string | null | undefined) {
  const [result, setResult] = useState<{
    phone: string;
    members: PatientOnPhone[];
  } | null>(null);

  useEffect(() => {
    if (!phone) {
      return;
    }
    let cancelled = false;
    getPatientsOnPhone(phone)
      .then((members) => {
        if (!cancelled) setResult({ phone, members });
      })
      .catch(() => {
        if (!cancelled) setResult({ phone, members: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [phone]);

  return phone && result?.phone === phone ? result.members : [];
}

/**
 * "Already registered on this number" - the family on it, a way to pick one
 * of them, and the explicit choice to register a new member instead. Nothing
 * here can overwrite an existing patient.
 */
export function FamilyOnNumberPanel({
  members,
  newMemberName,
  decision,
  onDecisionChange,
  onUseExisting,
  useExistingLabel = "Select",
  error,
  className,
}: {
  members: readonly PatientOnPhone[];
  newMemberName: string;
  decision: FamilyDecision;
  onDecisionChange: (decision: FamilyDecision) => void;
  /** Omitted where picking an existing patient means nothing (e.g. edit). */
  onUseExisting?: (member: PatientOnPhone) => void;
  useExistingLabel?: string;
  error?: string | null;
  className?: string;
}) {
  if (members.length === 0) {
    return null;
  }
  const name = newMemberName.trim() || "this person";

  return (
    <div
      className={cn(
        "rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/30",
        className,
      )}
      role="group"
      aria-label="Patients already registered on this number"
    >
      <p className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-200">
        <Users className="h-3.5 w-3.5" />
        Already registered on this number ({members.length})
      </p>
      <ul className="mt-2 space-y-1.5">
        {members.map((member) => (
          <li
            key={member.id}
            className="flex items-center justify-between gap-2 rounded-md bg-white/80 px-2.5 py-1.5 dark:bg-black/30"
          >
            <span className="min-w-0">
              <span className="font-medium text-foreground">
                {member.fullName}
              </span>
              <span className="ml-1.5 text-muted-foreground">
                {[
                  member.patientNumber,
                  [member.age != null ? `${member.age}y` : "", member.gender]
                    .filter(Boolean)
                    .join(" "),
                  member.familyRelation,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            {onUseExisting ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 shrink-0 text-xs"
                onClick={() => onUseExisting(member)}
              >
                {useExistingLabel}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          className="mt-0.5 h-3.5 w-3.5 accent-[var(--brand-primary)]"
          checked={decision.registerAsFamilyMember}
          onChange={(event) =>
            onDecisionChange({
              ...decision,
              registerAsFamilyMember: event.target.checked,
            })
          }
        />
        <span>
          Register <span className="font-semibold">{name}</span> as a new
          family member on this number
        </span>
      </label>

      {decision.registerAsFamilyMember ? (
        <label className="mt-2 flex items-center gap-2 text-xs">
          <span className="font-medium text-foreground">Relation</span>
          <select
            aria-label="Relation to the family on this number"
            value={decision.familyRelation}
            onChange={(event) =>
              onDecisionChange({
                ...decision,
                familyRelation: event.target.value,
              })
            }
            className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          >
            <option value="">Select…</option>
            {FAMILY_RELATIONS.filter((relation) => relation !== "Self").map(
              (relation) => (
                <option key={relation} value={relation}>
                  {relation}
                </option>
              ),
            )}
          </select>
        </label>
      ) : null}

      {error ? <p className="mt-2 text-destructive">{error}</p> : null}
    </div>
  );
}
