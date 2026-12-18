"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import { getPatientById, type PatientDetail } from "@/services/patients.service";
import {
  otherFamilyOnNumber,
  registrationSections,
  type FamilyMemberOnNumber,
} from "../patient-record-details.helpers";

/**
 * What registration recorded — contact, address, emergency contact, the intake
 * answers and consents — in the record's sidebar. The journey's own summary
 * carries none of it, so it is fetched from the patient record.
 *
 * Only answered questions are listed. The first two sections show; the rest
 * fold so the clinical cards around it stay within reach. The family on the
 * patient's number is listed under Personal, so "Spouse" says whose.
 */
export function JourneyRegistrationDetails({
  patientId,
  family,
  onOpenRelation,
}: {
  patientId: string;
  /** The others on the patient's number, from the journey's sidebar. */
  family: readonly FamilyMemberOnNumber[];
  onOpenRelation: (relationPatientId: string) => void;
}) {
  const phoneCurrency = useTenantPhoneCurrency();
  const [loaded, setLoaded] = useState<{
    patientId: string;
    patient: PatientDetail | null;
  } | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    getPatientById(patientId)
      .then((patient) => {
        if (active) setLoaded({ patientId, patient });
      })
      .catch(() => {
        if (active) setLoaded({ patientId, patient: null });
      });
    return () => {
      active = false;
    };
  }, [patientId]);

  const current = loaded?.patientId === patientId ? loaded : null;
  if (!current) {
    return (
      <p className="flex items-center gap-2 text-[0.75rem] text-[var(--journey-ink-soft)]">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        Loading details…
      </p>
    );
  }
  if (!current.patient) {
    return (
      <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
        Registration details could not be loaded.
      </p>
    );
  }

  const sections = registrationSections(
    current.patient,
    (value) => formatPhoneForDisplay(value, phoneCurrency) || value,
    family,
  );
  const relatives = otherFamilyOnNumber(patientId, family);
  if (sections.length === 0) {
    return (
      <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
        Nothing recorded at registration.
      </p>
    );
  }

  const visible = expanded ? sections : sections.slice(0, 2);

  return (
    <div className="flex flex-col gap-2">
      {visible.map((section) => (
        <div key={section.title}>
          <h4 className="journey-display mb-0.5 text-[0.625rem] font-semibold tracking-[1.2px] text-[var(--journey-plum)] uppercase">
            {section.title}
          </h4>
          {section.rows.map((row) => (
            <div
              key={row.label}
              className="flex justify-between gap-3 border-b border-dashed border-[var(--journey-line)] py-1.5 text-[0.78125rem] last:border-none"
            >
              <span className="shrink-0 text-[var(--journey-ink-soft)]">
                {row.label}
              </span>
              <b className="min-w-0 break-words text-right font-semibold text-[var(--journey-ink)]">
                {row.value}
              </b>
            </div>
          ))}
          {section.title === "Personal" && relatives.length ? (
            <div className="pt-1.5">
              <span className="text-[0.78125rem] text-[var(--journey-ink-soft)]">
                Family on this number
              </span>
              <ul className="mt-1 flex flex-col gap-1">
                {relatives.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-baseline justify-between gap-3 text-[0.75rem]"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenRelation(member.id)}
                      className="min-w-0 truncate cursor-pointer text-left font-semibold text-[var(--journey-plum)] hover:underline"
                      title={`${member.fullName} · ${member.patientNumber}`}
                    >
                      {member.fullName}
                      <span className="ml-1 font-normal text-[var(--journey-ink-soft)]">
                        {member.patientNumber}
                      </span>
                    </button>
                    <span className="shrink-0 text-[var(--journey-ink-soft)]">
                      {member.familyRelation ?? "Relation not recorded"}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ))}
      {sections.length > 2 ? (
        <button
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          className="journey-display flex cursor-pointer items-center gap-1 text-left text-[0.6875rem] font-semibold text-[var(--journey-slate)] hover:underline"
        >
          {expanded
            ? "Show less"
            : `Show all (${sections
                .slice(2)
                .map((section) => section.title.toLowerCase())
                .join(", ")})`}
          <ChevronDown
            className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
      ) : null}
    </div>
  );
}
