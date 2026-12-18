"use client";

import { cn } from "@/components/ui/utils";
import { Controller, UseFormReturn, useFieldArray } from "react-hook-form";
import { FileCheck2, FileText, PenLine, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import {
  emptyCouncilRegistration,
  emptyQualificationRow,
} from "../staff-onboarding.schema";
import {
  DEVICE_COMPETENCY_OPTIONS,
  MEDICAL_COUNCIL_OPTIONS,
  PHARMACY_QUALIFICATION_OPTIONS,
  POSTGRADUATE_DEGREE_OPTIONS,
} from "../staff-onboarding.constants";
import {
  AddRowButton,
  ChipGroup,
  EmptyRowsNote,
  Field,
  FieldRow,
  Fieldset,
  NoteBox,
  RepeatHead,
  RepeatRow,
  UploadRow,
  compactInput,
  compactSelectTrigger,
  fieldErrorMessage,
  invalidInputClass,
} from "./fields";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  isEditing: boolean;
  /** Drives which credential fieldsets apply, exactly as in the design. */
  staffCategory: string;
}

const REGISTRATION_GRID =
  "grid-cols-[1fr] sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)_100px_auto]";
const QUALIFICATION_GRID =
  "grid-cols-[1fr] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_100px_auto]";

export function StaffCredentialsStep({ form, staffCategory }: Props) {
  const { control, register, watch, setValue } = form;
  const { errors } = form.formState;

  const councils = useFieldArray({
    control,
    name: "onboarding.councilRegistrations",
  });
  const fellowships = useFieldArray({
    control,
    name: "onboarding.fellowships",
  });
  const certifications = useFieldArray({
    control,
    name: "onboarding.certifications",
  });

  const competencies = watch("onboarding.deviceCompetencies");
  /** The message on a field, so each input can turn red and say why. */
  const errorAt = (path: string) => fieldErrorMessage(errors, path);

  const isClinician =
    staffCategory === "dermatologist" ||
    staffCategory === "aesthetic_physician";
  const isTherapist = staffCategory === "therapist";
  const isPharmacist = staffCategory === "pharmacist";
  const isGeneric = !isClinician && !isTherapist && !isPharmacist;

  const toggleCompetency = (value: string) =>
    setValue(
      "onboarding.deviceCompetencies",
      competencies.includes(value)
        ? competencies.filter((item) => item !== value)
        : [...competencies, value],
      { shouldDirty: true },
    );

  return (
    <>
      {isClinician ? (
        <Fieldset legend="Council registration">
          <RepeatHead
            columns={[
              "Medical council",
              "Registration number",
              "Registered since",
              "",
            ]}
            className={REGISTRATION_GRID}
          />
          {councils.fields.map((field, index) => (
            <RepeatRow
              key={field.id}
              className={REGISTRATION_GRID}
              onRemove={
                councils.fields.length > 1
                  ? () => councils.remove(index)
                  : undefined
              }
              removeLabel="Remove registration"
            >
              <Controller
                control={control}
                name={`onboarding.councilRegistrations.${index}.councilName`}
                render={({ field: councilField }) => (
                  <Select
                    value={councilField.value || undefined}
                    onValueChange={councilField.onChange}
                  >
                    <SelectTrigger
                      aria-invalid={Boolean(fieldErrorMessage(errors, `onboarding.councilRegistrations.${index}.councilName`))}
                      className={cn(
                        compactSelectTrigger,
                        fieldErrorMessage(errors, `onboarding.councilRegistrations.${index}.councilName`) &&
                          invalidInputClass,
                      )}
                    >
                      <SelectValue placeholder="Select council" />
                    </SelectTrigger>
                    <SelectContent>
                      {MEDICAL_COUNCIL_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <Input
                placeholder="DMC/R/XXXXX"
                aria-invalid={Boolean(fieldErrorMessage(errors, `onboarding.councilRegistrations.${index}.registrationNumber`))}
                className={cn(
                  compactInput,
                  fieldErrorMessage(errors, `onboarding.councilRegistrations.${index}.registrationNumber`) &&
                    invalidInputClass,
                )}
                {...register(
                  `onboarding.councilRegistrations.${index}.registrationNumber`,
                )}
              />
              <Input
                placeholder="2014"
                inputMode="numeric"
                aria-invalid={Boolean(
                  errorAt(
                    `onboarding.councilRegistrations.${index}.registeredSince`,
                  ),
                )}
                className={cn(
                  compactInput,
                  errorAt(
                    `onboarding.councilRegistrations.${index}.registeredSince`,
                  ) && invalidInputClass,
                )}
                {...register(
                  `onboarding.councilRegistrations.${index}.registeredSince`,
                )}
              />
            </RepeatRow>
          ))}
          {councils.fields.map((field, index) => {
            const message =
              errorAt(`onboarding.councilRegistrations.${index}.councilName`) ??
              errorAt(
                `onboarding.councilRegistrations.${index}.registrationNumber`,
              ) ??
              errorAt(`onboarding.councilRegistrations.${index}.registeredSince`);
            return message ? (
              <p
                key={`${field.id}-error`}
                role="alert"
                className="mb-2 text-[11px] leading-[1.45] text-destructive"
              >
                {councils.fields.length > 1
                  ? `Registration ${index + 1}: ${message}`
                  : message}
              </p>
            ) : null;
          })}
          <div className="mb-2">
            <AddRowButton
              onClick={() => councils.append(emptyCouncilRegistration())}
            >
              Add another registration
            </AddRowButton>
          </div>
          <p className="mb-3 text-[11px] text-muted-foreground">
            Add each council this member holds a live registration with.
          </p>
          <UploadRow
            icon={<FileText className="size-4" />}
            title="Council registration certificate"
            kind="council_certificate"
            description="PDF or JPG. Renewal certificate if the registration is periodically renewed."
            disabledReason="Documents can be added once the staff member is saved."
          />
        </Fieldset>
      ) : null}

      {isClinician ? (
        <Fieldset legend="Qualifications">
          <FieldRow columns={3}>
            <Field
              label="Undergraduate degree"
              required
              error={fieldErrorMessage(errors, "onboarding.undergraduate.title")}
            >
              <Input
                placeholder="MBBS"
                aria-invalid={Boolean(
                  fieldErrorMessage(errors, "onboarding.undergraduate.title"),
                )}
                className={cn(
                  compactInput,
                  fieldErrorMessage(errors, "onboarding.undergraduate.title") &&
                    invalidInputClass,
                )}
                {...register("onboarding.undergraduate.title")}
              />
            </Field>
            <Field label="College / university">
              <Input
                className={compactInput}
                {...register("onboarding.undergraduate.institution")}
              />
            </Field>
            <Field
              label="Year"
              error={errorAt("onboarding.undergraduate.year")}
            >
              <Input
                inputMode="numeric"
                aria-invalid={Boolean(errorAt("onboarding.undergraduate.year"))}
                className={cn(
                  compactInput,
                  errorAt("onboarding.undergraduate.year") && invalidInputClass,
                )}
                {...register("onboarding.undergraduate.year")}
              />
            </Field>
          </FieldRow>

          <FieldRow columns={3}>
            <Field label="Postgraduate degree">
              <Controller
                control={control}
                name="onboarding.postgraduate.title"
                render={({ field }) => (
                  <Select
                    value={field.value || "__none"}
                    onValueChange={(value) =>
                      field.onChange(value === "__none" ? "" : value)
                    }
                  >
                    <SelectTrigger className={compactSelectTrigger}>
                      <SelectValue placeholder="None" />
                    </SelectTrigger>
                    <SelectContent>
                      {POSTGRADUATE_DEGREE_OPTIONS.map((option) => (
                        <SelectItem
                          key={option.value || "__none"}
                          value={option.value || "__none"}
                        >
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="College / university">
              <Input
                className={compactInput}
                {...register("onboarding.postgraduate.institution")}
              />
            </Field>
            <Field
              label="Year"
              error={errorAt("onboarding.postgraduate.year")}
            >
              <Input
                inputMode="numeric"
                aria-invalid={Boolean(errorAt("onboarding.postgraduate.year"))}
                className={cn(
                  compactInput,
                  errorAt("onboarding.postgraduate.year") && invalidInputClass,
                )}
                {...register("onboarding.postgraduate.year")}
              />
            </Field>
          </FieldRow>

          <p className="mb-2 text-[11.5px] font-medium text-foreground/80">
            Fellowships and further training
          </p>
          <RepeatHead
            columns={["Fellowship or training", "Awarding body", "Year", ""]}
            className={QUALIFICATION_GRID}
          />
          {fellowships.fields.length === 0 ? (
            <EmptyRowsNote>None added.</EmptyRowsNote>
          ) : null}
          {fellowships.fields.map((field, index) => (
            <RepeatRow
              key={field.id}
              className={QUALIFICATION_GRID}
              onRemove={() => fellowships.remove(index)}
              removeLabel="Remove fellowship"
            >
              <Input
                placeholder="Fellowship in Dermatosurgery"
                className={compactInput}
                {...register(`onboarding.fellowships.${index}.title`)}
              />
              <Input
                placeholder="IADVL"
                className={compactInput}
                {...register(`onboarding.fellowships.${index}.institution`)}
              />
              <Input
                inputMode="numeric"
                aria-invalid={Boolean(
                  errorAt(`onboarding.fellowships.${index}.year`),
                )}
                className={cn(
                  compactInput,
                  errorAt(`onboarding.fellowships.${index}.year`) &&
                    invalidInputClass,
                )}
                {...register(`onboarding.fellowships.${index}.year`)}
              />
            </RepeatRow>
          ))}
          {fellowships.fields.map((field, index) => {
            const message = errorAt(`onboarding.fellowships.${index}.year`);
            return message ? (
              <p
                key={`${field.id}-error`}
                role="alert"
                className="mb-2 text-[11px] leading-[1.45] text-destructive"
              >
                {`Fellowship ${index + 1}: ${message}`}
              </p>
            ) : null;
          })}
          <div className="mb-3">
            <AddRowButton
              onClick={() => fellowships.append(emptyQualificationRow())}
            >
              Add fellowship
            </AddRowButton>
          </div>

          <UploadRow
            icon={<FileText className="size-4" />}
            title="Degree certificates"
            kind="degree_certificate"
            description="One file per qualification."
            disabledReason="Documents can be added once the staff member is saved."
          />
        </Fieldset>
      ) : null}

      {isTherapist ? (
        <>
          <Fieldset legend="Certification">
            <RepeatHead
              columns={["Certification", "Issuing institute", "Year", ""]}
              className={QUALIFICATION_GRID}
            />
            {certifications.fields.length === 0 ? (
              <EmptyRowsNote>None added.</EmptyRowsNote>
            ) : null}
            {certifications.fields.map((field, index) => (
              <RepeatRow
                key={field.id}
                className={QUALIFICATION_GRID}
                onRemove={() => certifications.remove(index)}
                removeLabel="Remove certification"
              >
                <Input
                  placeholder="Diploma in Cosmetology"
                  className={compactInput}
                  {...register(`onboarding.certifications.${index}.title`)}
                />
                <Input
                  className={compactInput}
                  {...register(
                    `onboarding.certifications.${index}.institution`,
                  )}
                />
                <Input
                  inputMode="numeric"
                  aria-invalid={Boolean(
                    errorAt(`onboarding.certifications.${index}.year`),
                  )}
                  className={cn(
                    compactInput,
                    errorAt(`onboarding.certifications.${index}.year`) &&
                      invalidInputClass,
                  )}
                  {...register(`onboarding.certifications.${index}.year`)}
                />
              </RepeatRow>
            ))}
            {certifications.fields.map((field, index) => {
              const message = errorAt(
                `onboarding.certifications.${index}.year`,
              );
              return message ? (
                <p
                  key={`${field.id}-error`}
                  role="alert"
                  className="mb-2 text-[11px] leading-[1.45] text-destructive"
                >
                  {`Certification ${index + 1}: ${message}`}
                </p>
              ) : null;
            })}
            <div className="mb-3">
              <AddRowButton
                onClick={() => certifications.append(emptyQualificationRow())}
              >
                Add certification
              </AddRowButton>
            </div>
            <UploadRow
              icon={<FileText className="size-4" />}
              title="Certificates"
              kind="training_certificate"
              description="Course completion and any device training certificates."
              disabledReason="Documents can be added once the staff member is saved."
            />
          </Fieldset>

          <Fieldset legend="Device and procedure competency">
            <ChipGroup
              options={DEVICE_COMPETENCY_OPTIONS.map((value) => ({
                value,
                label: value,
              }))}
              selected={competencies}
              onToggle={toggleCompetency}
            />
          </Fieldset>
        </>
      ) : null}

      {isPharmacist ? (
        <Fieldset legend="Pharmacy council registration">
          <FieldRow columns={3}>
            <Field
              label="Qualification"
              required
              error={fieldErrorMessage(
                errors,
                "onboarding.highestQualification.title",
              )}
            >
              <Controller
                control={control}
                name="onboarding.highestQualification.title"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                  >
                    <SelectTrigger
                      aria-invalid={Boolean(
                        errorAt("onboarding.highestQualification.title"),
                      )}
                      className={cn(
                        compactSelectTrigger,
                        errorAt("onboarding.highestQualification.title") &&
                          invalidInputClass,
                      )}
                    >
                      <SelectValue placeholder="Select" />
                    </SelectTrigger>
                    <SelectContent>
                      {PHARMACY_QUALIFICATION_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field
              label="State pharmacy council reg. no."
              required
              error={fieldErrorMessage(
                errors,
                "onboarding.councilRegistrations.0.registrationNumber",
              )}
            >
              <Input
                aria-invalid={Boolean(
                  errorAt(
                    "onboarding.councilRegistrations.0.registrationNumber",
                  ),
                )}
                className={cn(
                  compactInput,
                  fieldErrorMessage(
                    errors,
                    "onboarding.councilRegistrations.0.registrationNumber",
                  ) && invalidInputClass,
                )}
                {...register(
                  "onboarding.councilRegistrations.0.registrationNumber",
                )}
              />
            </Field>
            <Field label="Valid till">
              <Input
                type="date"
                className={compactInput}
                {...register("onboarding.councilRegistrations.0.validTill")}
              />
            </Field>
          </FieldRow>
          <UploadRow
            icon={<FileText className="size-4" />}
            title="Registration certificate"
            kind="pharmacy_registration_certificate"
            description="Required before pharmacy module access is granted."
            disabledReason="Documents can be added once the staff member is saved."
          />
        </Fieldset>
      ) : null}

      {isGeneric ? (
        <Fieldset legend="Qualification">
          <FieldRow columns={3}>
            <Field
              label="Highest qualification"
              error={fieldErrorMessage(
                errors,
                "onboarding.highestQualification.title",
              )}
            >
              <Input
                aria-invalid={Boolean(
                  errorAt("onboarding.highestQualification.title"),
                )}
                className={cn(
                  compactInput,
                  errorAt("onboarding.highestQualification.title") &&
                    invalidInputClass,
                )}
                {...register("onboarding.highestQualification.title")}
              />
            </Field>
            <Field label="Institution">
              <Input
                className={compactInput}
                {...register("onboarding.highestQualification.institution")}
              />
            </Field>
            <Field
              label="Year"
              error={errorAt("onboarding.highestQualification.year")}
            >
              <Input
                inputMode="numeric"
                aria-invalid={Boolean(
                  errorAt("onboarding.highestQualification.year"),
                )}
                className={cn(
                  compactInput,
                  errorAt("onboarding.highestQualification.year") &&
                    invalidInputClass,
                )}
                {...register("onboarding.highestQualification.year")}
              />
            </Field>
          </FieldRow>
        </Fieldset>
      ) : null}

      {isClinician ? (
        <Fieldset legend="Practice essentials">
          <FieldRow>
            <Field label="Professional indemnity insurer" marker="Private">
              <Input
                className={compactInput}
                {...register("onboarding.indemnityInsurer")}
              />
            </Field>
            <Field
              label="Policy valid till"
              marker="Private"
              hint="The platform reminds this member 45 days before expiry."
            >
              <Input
                type="date"
                className={compactInput}
                {...register("onboarding.indemnityValidTill")}
              />
            </Field>
          </FieldRow>
          <UploadRow
            icon={<FileCheck2 className="size-4" />}
            title="Indemnity policy"
            kind="indemnity_policy"
            description="The current policy schedule, PDF or photo. Kept private."
            disabledReason="Documents can be added once the staff member is saved."
          />
          <UploadRow
            icon={<PenLine className="size-4" />}
            title="Digital signature"
            kind="digital_signature"
            description="Signed on white paper, photographed or scanned. Printed on prescriptions and reports."
            disabledReason="Documents can be added once the staff member is saved."
          />
        </Fieldset>
      ) : null}

      <Fieldset legend="Identity proof">
        <UploadRow
          icon={<ShieldCheck className="size-4" />}
          title="Government photo ID"
          kind="government_photo_id"
          description="PAN, passport, voter ID or driving licence. If Aadhaar is uploaded, mask the first eight digits."
          disabledReason="Documents can be added once the staff member is saved."
        />
        <NoteBox title="Held, not shown" tone="muted">
          Identity and address documents are stored for statutory records only.
          They are excluded from every public view, every export and every API
          response that serves the booking site.
        </NoteBox>
      </Fieldset>
    </>
  );
}
