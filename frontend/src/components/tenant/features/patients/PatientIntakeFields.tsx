"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  CONCERN_AREAS,
  GUARDIAN_RELATIONSHIPS,
  MEDICAL_CONDITIONS,
  PREGNANCY_STATUSES,
  REFERRAL_SOURCES,
  otherMedicalHistory,
  showGuardianFields,
  toggleIntakeSelection,
  type PatientIntakeValues,
} from "@/components/tenant/features/patients/patient-intake.helpers";

/**
 * The intake form's fields, rendered the same way wherever the intake is
 * asked — today that is the full Add Patient page, which mounts these in the
 * same order as the paper form. (Reception's quick dialog deliberately skips
 * them; it only registers name, phone, gender and date of birth.)
 *
 * Plain controlled inputs rather than react-hook-form fields: none of this is
 * required or cross-validated, and the required half of the page is handled by
 * its own form library.
 */
export type IntakePatch = Partial<PatientIntakeValues>;

function FieldLabel({
  children,
  htmlFor,
}: {
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-2 block text-xs font-medium text-gray-900 dark:text-white"
    >
      {children}
    </Label>
  );
}

/** A tick list, as on the paper form. */
function CheckList({
  name,
  options,
  selected,
  onToggle,
  columns = 3,
}: {
  name: string;
  options: readonly string[];
  selected: string[];
  onToggle: (value: string) => void;
  columns?: 2 | 3;
}) {
  return (
    <div
      className={`grid gap-x-4 gap-y-2 ${columns === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}
    >
      {options.map((option) => {
        const id = `${name}-${option.replace(/\W+/g, "-").toLowerCase()}`;
        return (
          <label
            key={option}
            htmlFor={id}
            className="flex cursor-pointer items-center gap-2 text-xs text-gray-700 dark:text-zinc-300"
          >
            <Checkbox
              id={id}
              checked={selected.includes(option)}
              onCheckedChange={() => onToggle(option)}
            />
            {option}
          </label>
        );
      })}
    </div>
  );
}

/**
 * Section 1's remainder — the identity questions the registration form did not
 * already ask. Rendered next to name, phone and date of birth rather than in a
 * section of its own, because that is where they sit on the paper form.
 */
export function PatientIntakeIdentityFields({
  values,
  onChange,
  phoneInput,
}: {
  values: PatientIntakeValues;
  onChange: (patch: IntakePatch) => void;
  /** The page and the dialog format phone numbers with the tenant's currency. */
  phoneInput?: (props: {
    value: string;
    onChange: (value: string) => void;
  }) => React.ReactNode;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div>
        <FieldLabel>Alternate No.</FieldLabel>
        {phoneInput ? (
          phoneInput({
            value: values.alternatePhone,
            onChange: (value) => onChange({ alternatePhone: value }),
          })
        ) : (
          <Input
            type="tel"
            placeholder="+91 98765 43211"
            value={values.alternatePhone}
            onChange={(event) =>
              onChange({ alternatePhone: event.target.value })
            }
          />
        )}
      </div>
      <div>
        <FieldLabel>Occupation</FieldLabel>
        <Input
          placeholder="e.g. Teacher"
          value={values.occupation}
          onChange={(event) => onChange({ occupation: event.target.value })}
        />
      </div>
      <div>
        <FieldLabel>How did you hear about us?</FieldLabel>
        <Select
          value={values.referralSource || "none"}
          onValueChange={(value) =>
            onChange({ referralSource: value === "none" ? "" : value })
          }
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select source" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Select source</SelectItem>
            {REFERRAL_SOURCES.map((source) => (
              <SelectItem key={source} value={source}>
                {source}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

/** Section 2 of the paper form. */
export function PatientIntakeConcernFields({
  values,
  onChange,
}: {
  values: PatientIntakeValues;
  onChange: (patch: IntakePatch) => void;
}) {
  return (
    <div className="space-y-4">
      <div>
        <FieldLabel>Main area of concern</FieldLabel>
        <CheckList
          name="concern"
          options={CONCERN_AREAS}
          selected={values.concernAreas}
          onToggle={(value) =>
            onChange({
              concernAreas: toggleIntakeSelection(values.concernAreas, value),
            })
          }
        />
      </div>
      <div>
        <FieldLabel>Please describe your concern</FieldLabel>
        <Textarea
          rows={3}
          placeholder="In the patient's own words"
          value={values.concernDetail}
          onChange={(event) => onChange({ concernDetail: event.target.value })}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FieldLabel>Since when? (duration)</FieldLabel>
          <Input
            placeholder="e.g. 3 months"
            value={values.concernDuration}
            onChange={(event) =>
              onChange({ concernDuration: event.target.value })
            }
          />
        </div>
        <div>
          <FieldLabel>Area(s) affected</FieldLabel>
          <Input
            placeholder="e.g. Cheeks, forehead"
            value={values.concernAreaAffected}
            onChange={(event) =>
              onChange({ concernAreaAffected: event.target.value })
            }
          />
        </div>
      </div>
    </div>
  );
}

/** Section 3 of the paper form. */
export function PatientIntakeHistoryFields({
  values,
  onChange,
}: {
  values: PatientIntakeValues;
  onChange: (patch: IntakePatch) => void;
}) {
  // Anything typed in earlier that is not one of the tick boxes has to survive
  // this form — it is still the patient's history.
  const otherHistory = otherMedicalHistory(values.medicalHistory);

  return (
    <div className="space-y-4">
      <div>
        <FieldLabel>Do you have, or have you had, any of the following?</FieldLabel>
        <CheckList
          name="condition"
          options={MEDICAL_CONDITIONS}
          selected={values.medicalHistory}
          onToggle={(value) =>
            onChange({
              medicalHistory: toggleIntakeSelection(
                values.medicalHistory,
                value,
              ),
              // Ticking a condition takes back "None of these".
              noKnownConditions: false,
            })
          }
        />
        <label
          htmlFor="condition-none-of-these"
          className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-gray-700 dark:text-zinc-300"
        >
          <Checkbox
            id="condition-none-of-these"
            checked={values.noKnownConditions}
            onCheckedChange={(checked) =>
              onChange(
                checked === true
                  ? {
                      noKnownConditions: true,
                      // Clears the listed conditions only; anything else on
                      // record ("Also on record") is kept.
                      medicalHistory: otherHistory,
                    }
                  : { noKnownConditions: false },
              )
            }
          />
          None of these
        </label>
        {otherHistory.length > 0 ? (
          <p className="mt-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            Also on record: {otherHistory.join(", ")}
          </p>
        ) : null}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <FieldLabel>Known allergies (medicine / cosmetic / food)</FieldLabel>
          <div className="flex items-center gap-3">
            <RadioGroup
              value={values.allergiesAnswer}
              onValueChange={(value) =>
                onChange({ allergiesAnswer: value as "no" | "yes" })
              }
              className="flex shrink-0 items-center gap-3"
              aria-label="Known allergies"
            >
              <label
                htmlFor="allergies-no"
                className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-700 dark:text-zinc-300"
              >
                <RadioGroupItem value="no" id="allergies-no" />
                No
              </label>
              <label
                htmlFor="allergies-yes"
                className="flex cursor-pointer items-center gap-1.5 text-xs text-gray-700 dark:text-zinc-300"
              >
                <RadioGroupItem value="yes" id="allergies-yes" />
                Yes →
              </label>
            </RadioGroup>
            <Input
              placeholder={
                values.allergiesAnswer === "no"
                  ? "No known allergies"
                  : "e.g. Penicillin (skin rash)"
              }
              disabled={values.allergiesAnswer === "no"}
              value={values.allergiesAnswer === "no" ? "" : values.allergies}
              onChange={(event) =>
                onChange({
                  allergies: event.target.value,
                  // Writing an allergy answers "Yes".
                  allergiesAnswer: "yes",
                })
              }
            />
          </div>
        </div>
        <div>
          <FieldLabel>Current medicines / supplements</FieldLabel>
          <Input
            placeholder="Comma separated"
            value={values.currentMedications}
            onChange={(event) =>
              onChange({ currentMedications: event.target.value })
            }
          />
        </div>
      </div>
      <div>
        <FieldLabel>Past skin / hair treatments or procedures</FieldLabel>
        <Textarea
          rows={2}
          placeholder="e.g. Laser hair removal, 2024"
          value={values.pastTreatments}
          onChange={(event) => onChange({ pastTreatments: event.target.value })}
        />
      </div>
      <div>
        <FieldLabel>For women</FieldLabel>
        <Select
          value={values.pregnancyStatus || "none"}
          onValueChange={(value) =>
            onChange({ pregnancyStatus: value === "none" ? "" : value })
          }
        >
          <SelectTrigger className="w-full md:w-72">
            <SelectValue placeholder="Select if applicable" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">Select if applicable</SelectItem>
            {PREGNANCY_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>
                {status}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}

function ConsentRow({
  id,
  checked,
  onCheckedChange,
  disabled,
  children,
}: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label
      htmlFor={id}
      className={`flex items-start gap-2.5 border-b border-dashed border-gray-200 py-2.5 text-xs leading-relaxed last:border-b-0 dark:border-zinc-800 ${
        disabled
          ? "cursor-not-allowed text-gray-400 dark:text-zinc-600"
          : "cursor-pointer text-gray-700 dark:text-zinc-300"
      }`}
    >
      <Checkbox
        id={id}
        className="mt-0.5"
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onCheckedChange(value === true)}
      />
      <span>{children}</span>
    </label>
  );
}

/** Sections 4 and 5 of the paper form — the consents and the declaration. */
export function PatientIntakeConsentFields({
  values,
  onChange,
  patientName,
  staffName,
  declaredOn,
  patientAge = null,
}: {
  values: PatientIntakeValues;
  onChange: (patch: IntakePatch) => void;
  /** Signs the declaration unless a guardian is named. */
  patientName?: string;
  /** From the date of birth; the guardian questions are for a minor. */
  patientAge?: number | null;
  /** "Completed with the patient by": the staff member signed in. */
  staffName?: string;
  /** When the intake was taken, on an edit; today for a new one. */
  declaredOn?: string;
}) {
  return (
    <div className="space-y-5">
      <div>
        <p className="mb-1 text-xs font-semibold text-gray-900 dark:text-white">
          Clinical photography
        </p>
        <p className="mb-1 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
          Photographs are stored in the patient&apos;s confidential record.
          Treatment is not affected by these choices.
        </p>
        <ConsentRow
          id="consent-photo-record"
          checked={values.photoConsentRecord}
          onCheckedChange={(checked) =>
            onChange({ photoConsentRecord: checked })
          }
        >
          Consents to clinical photographs being taken and stored in the medical
          record.
        </ConsentRow>
        <ConsentRow
          id="consent-photo-education"
          checked={values.photoConsentEducation}
          onCheckedChange={(checked) =>
            onChange({ photoConsentEducation: checked })
          }
        >
          Consents to anonymised images being used for medical education /
          training.
        </ConsentRow>
        <ConsentRow
          id="consent-photo-marketing"
          checked={values.photoConsentMarketing}
          onCheckedChange={(checked) =>
            onChange({ photoConsentMarketing: checked })
          }
        >
          Consents to images (face may be visible) being used on the
          clinic&apos;s website / social media.
        </ConsentRow>
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold text-gray-900 dark:text-white">
          AI assistance during consultation
        </p>
        <p className="mb-1 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
          The doctor reviews everything and makes all final decisions. Declining
          changes nothing about the consultation or its cost.
        </p>
        <ConsentRow
          id="consent-ai-assist"
          checked={values.aiAssistConsent}
          onCheckedChange={(checked) =>
            onChange({
              aiAssistConsent: checked,
              aiDeclined: checked ? false : values.aiDeclined,
              // Declining the assistant withdraws the recording with it — the
              // recording exists only to feed it.
              aiRecordingConsent: checked ? values.aiRecordingConsent : false,
            })
          }
        >
          Consents to an AI-based assistant being used during the consultation
          to record concerns and help prepare the notes and prescription.
        </ConsentRow>
        <ConsentRow
          id="consent-ai-recording"
          checked={values.aiRecordingConsent}
          disabled={!values.aiAssistConsent}
          onCheckedChange={(checked) =>
            onChange({ aiRecordingConsent: checked })
          }
        >
          Also consents to the consultation being audio-recorded / transcribed
          for this purpose. <span className="text-gray-400">(optional)</span>
        </ConsentRow>
        <ConsentRow
          id="consent-ai-declined"
          checked={values.aiDeclined}
          onCheckedChange={(checked) =>
            onChange(
              checked
                ? {
                    aiDeclined: true,
                    aiAssistConsent: false,
                    aiRecordingConsent: false,
                  }
                : { aiDeclined: false },
            )
          }
        >
          Does <b>not</b> wish AI to be used — standard documentation only.
        </ConsentRow>
      </div>

      <div>
        <p className="mb-1 text-xs font-semibold text-gray-900 dark:text-white">
          Declaration &amp; data privacy
        </p>
        <p className="mb-1 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
          The patient confirms the information given is true and complete, and
          consents to the clinic collecting and processing their personal and
          health information for diagnosis, treatment and clinic records under
          the Digital Personal Data Protection Act, 2023. They may ask to see,
          correct or withdraw it at any time.
        </p>
        <ConsentRow
          id="consent-declaration"
          checked={values.intakeDeclarationAccepted}
          onCheckedChange={(checked) =>
            onChange({ intakeDeclarationAccepted: checked })
          }
        >
          The sections above were explained, the patient&apos;s questions were
          answered, and they give this declaration and these consents freely.
        </ConsentRow>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <ReadOnlyField
            label="Patient / guardian name"
            value={values.guardianName.trim() || patientName?.trim() || ""}
            placeholder="Filled from the patient's name"
          />
          <ReadOnlyField label="Date" value={formatDeclarationDate(declaredOn)} />
        </div>
      </div>

      {showGuardianFields(patientAge, values) ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <FieldLabel>Guardian name (if patient is a minor)</FieldLabel>
            <Input
              placeholder="e.g. Sunita Sharma"
              value={values.guardianName}
              onChange={(event) => onChange({ guardianName: event.target.value })}
            />
          </div>
          <div>
            <FieldLabel>Relationship of guardian</FieldLabel>
            <Select
              value={values.guardianRelationship || "none"}
              onValueChange={(value) =>
                onChange({ guardianRelationship: value === "none" ? "" : value })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select relationship" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Select relationship</SelectItem>
                {GUARDIAN_RELATIONSHIPS.map((relationship) => (
                  <SelectItem key={relationship} value={relationship}>
                    {relationship}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      ) : null}

      <div className="border-t border-dashed border-gray-200 pt-4 dark:border-zinc-800">
        <p className="mb-2 text-xs font-semibold text-gray-900 dark:text-white">
          Completed with the patient by
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <ReadOnlyField
            label="Staff name"
            value={staffName?.trim() || ""}
            placeholder="The staff member signed in"
          />
          <ReadOnlyField
            label="Signature"
            value="Signed electronically when you save"
          />
        </div>
        <p className="mt-2 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-400">
          Saving stamps these consents with the time and the staff member signed
          in. Handwritten signatures stay on the paper copy in Documents.
        </p>
      </div>
    </div>
  );
}

/** A value the form shows but does not ask for, styled like its inputs. */
function ReadOnlyField({
  label,
  value,
  placeholder = "",
}: {
  label: string;
  value: string;
  placeholder?: string;
}) {
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <div
        className={`flex h-9 items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm dark:border-zinc-800 dark:bg-zinc-900 ${
          value
            ? "text-gray-900 dark:text-white"
            : "text-gray-400 dark:text-zinc-500"
        }`}
      >
        {value || placeholder}
      </div>
    </div>
  );
}

function formatDeclarationDate(value?: string): string {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
}
