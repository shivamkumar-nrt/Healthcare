"use client";

import { UseFormReturn } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import {
  NEVER_PUBLISHED_ROWS,
  PUBLISH_CONSENT_ROWS,
  SEPARATE_CONSENT_ROWS,
} from "../staff-onboarding.constants";
import {
  Field,
  FieldRow,
  Fieldset,
  NoteBox,
  ToggleRow,
  compactInput,
} from "./fields";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  /** Clinic contact shown as the grievance route, per the DPDP Act. */
  grievanceContact?: string;
  /**
   * Whether patients can book this member. Without a booking profile there is
   * nothing to publish, so only the declaration is asked.
   */
  bookable?: boolean;
}

export function StaffConsentStep({
  form,
  grievanceContact,
  bookable = true,
}: Props) {
  const { register, watch, setValue } = form;

  const consents = watch("onboarding.consents");
  const declarationSigned = watch("onboarding.declarationSigned");
  const dataUseAcknowledged = watch("onboarding.dataUseAcknowledged");

  const setConsent = (consentKey: string, isGranted: boolean) =>
    setValue(
      "onboarding.consents",
      { ...consents, [consentKey]: isGranted },
      { shouldDirty: true },
    );

  // One switch for the whole "Shown to patients" list: it turns everything on,
  // and once everything is on it offers to turn everything off again.
  const allPublishOn = PUBLISH_CONSENT_ROWS.every((row) =>
    Boolean(consents[row.consentKey]),
  );
  const setAllPublish = (isGranted: boolean) =>
    setValue(
      "onboarding.consents",
      {
        ...consents,
        ...Object.fromEntries(
          PUBLISH_CONSENT_ROWS.map((row) => [row.consentKey, isGranted]),
        ),
      },
      { shouldDirty: true },
    );

  return (
    <>
      {bookable ? (
        <>
      <NoteBox title="Why this is asked">
        Under the Digital Personal Data Protection Act 2023 personal data may be
        published only with specific, informed consent, and only for the purpose
        stated. That purpose here is{" "}
        <strong className="font-semibold text-foreground">
          helping patients choose and book the right practitioner
        </strong>
        . Refusing any switch below does not affect employment or EMR access.
      </NoteBox>

      <Fieldset legend="Publish on the booking page">
        <div className="overflow-hidden rounded-[9px] border border-border">
          <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">
              Shown to patients
            </span>
            <button
              type="button"
              onClick={() => setAllPublish(!allPublishOn)}
              className="ml-auto text-[11px] font-medium text-primary hover:underline"
            >
              {allPublishOn ? "Turn all off" : "Turn all on"}
            </button>
          </div>
          {PUBLISH_CONSENT_ROWS.map((row) => (
            <ToggleRow
              key={row.consentKey}
              title={row.label}
              hint={row.hint}
              checked={Boolean(consents[row.consentKey])}
              onCheckedChange={(next) => setConsent(row.consentKey, next)}
            />
          ))}
        </div>
      </Fieldset>

      <Fieldset legend="Never published">
        <div className="overflow-hidden rounded-[9px] border border-border">
          {NEVER_PUBLISHED_ROWS.map((row) => (
            <ToggleRow
              key={row.label}
              title={row.label}
              hint={row.hint}
              checked={false}
              disabled
              lockedNote="Never published"
            />
          ))}
        </div>
      </Fieldset>

      <Fieldset legend="Separate consents">
        <p className="mb-1 text-[11px] text-muted-foreground">
          These go beyond the booking page, so each is asked for on its own.
        </p>
        {SEPARATE_CONSENT_ROWS.map((row) => (
          <label
            key={row.consentKey}
            className="flex cursor-pointer items-start gap-3 border-b border-border py-3 last:border-b-0"
          >
            <Checkbox
              className="mt-0.5"
              checked={Boolean(consents[row.consentKey])}
              onCheckedChange={(checked) =>
                setConsent(row.consentKey, checked === true)
              }
            />
            <span className="text-xs leading-[1.55]">
              <strong className="font-semibold text-foreground">
                {row.label}
              </strong>{" "}
              <span className="text-muted-foreground">{row.hint}</span>
            </span>
          </label>
        ))}
      </Fieldset>

        </>
      ) : null}

      <Fieldset legend="Declaration">
        <label className="flex cursor-pointer items-start gap-3 border-b border-border py-3">
          <Checkbox
            className="mt-0.5"
            checked={declarationSigned}
            onCheckedChange={(checked) =>
              setValue("onboarding.declarationSigned", checked === true, {
                shouldDirty: true,
              })
            }
          />
          <span className="text-xs leading-[1.55] text-foreground">
            The qualifications, registration and experience entered above are
            true, and the clinic will be updated within 30 days if registration
            status changes.
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 py-3">
          <Checkbox
            className="mt-0.5"
            checked={dataUseAcknowledged}
            onCheckedChange={(checked) =>
              setValue("onboarding.dataUseAcknowledged", checked === true, {
                shouldDirty: true,
              })
            }
          />
          <span className="text-xs leading-[1.55] text-foreground">
            {bookable ? (
              <>
                How this data will be used has been read, and any consent above
                can be withdrawn at any time from profile settings or by writing
                to the grievance officer.
                <span className="mt-1 block text-[11px] text-muted-foreground">
                  Withdrawal takes effect on the booking page within 24 hours.
                  Records the clinic must keep by law — council registration
                  against consultations already signed — are retained for the
                  statutory period.
                </span>
              </>
            ) : (
              <>
                How this data will be used has been read. Records the clinic must
                keep by law are retained for the statutory period.
              </>
            )}
          </span>
        </label>

        <FieldRow className="mt-1">
          <Field
            label="Full name, typed as a signature"
            htmlFor="staff-signature"
          >
            <Input
              id="staff-signature"
              placeholder="Full legal name"
              className={compactInput}
              {...register("onboarding.declarationSignedName")}
            />
          </Field>
          <Field label="Date" htmlFor="staff-signature-date">
            <Input
              id="staff-signature-date"
              type="date"
              className={compactInput}
              {...register("onboarding.declarationDate")}
            />
          </Field>
        </FieldRow>

        <NoteBox title="Grievance officer" tone="muted" className="mb-0">
          {grievanceContact ??
            "Contact details are set by the clinic administrator."}{" "}
          Every change to these switches is logged with a timestamp as the
          consent record.
        </NoteBox>
      </Fieldset>
    </>
  );
}
