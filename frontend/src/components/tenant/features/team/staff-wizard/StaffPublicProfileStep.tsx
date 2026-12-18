"use client";

import { Controller, UseFormReturn, useFieldArray } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import { emptyMembership, emptyProfileLink } from "../staff-onboarding.schema";
import {
  CONDITION_OPTIONS,
  CONSULT_LANGUAGE_OPTIONS,
  PROFILE_LINK_SITE_OPTIONS,
} from "../staff-onboarding.constants";
import {
  AddRowButton,
  ChipGroup,
  EmptyRowsNote,
  Field,
  FieldRow,
  Fieldset,
  RepeatHead,
  RepeatRow,
  compactInput,
  compactSelectTrigger,
  fieldErrorMessage,
  invalidInputClass,
} from "./fields";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
}

const MEMBERSHIP_GRID =
  "grid-cols-[1fr] sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_110px_auto]";
const LINK_GRID = "grid-cols-[1fr] sm:grid-cols-[190px_minmax(0,1fr)_auto]";

const PROFILE_SUMMARY_LIMIT = 600;

export function StaffPublicProfileStep({ form }: Props) {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const memberships = useFieldArray({
    control,
    name: "onboarding.memberships",
  });
  const links = useFieldArray({ control, name: "onboarding.profileLinks" });

  const conditions = watch("onboarding.conditionsTreated");
  const languages = watch("onboarding.consultationLanguages");
  const summary = watch("onboarding.profileSummary") ?? "";
  const yearsError = fieldErrorMessage(errors, "onboarding.yearsInPractice");

  const toggleFrom = (
    fieldName:
      "onboarding.conditionsTreated" | "onboarding.consultationLanguages",
    current: string[],
    value: string,
  ) =>
    setValue(
      fieldName,
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
      { shouldDirty: true },
    );

  return (
    <>
      <Fieldset legend="Headline">
        <FieldRow>
          <Field
            label="Professional headline"
            htmlFor="staff-headline"
            hint="One line under the name. Avoid abbreviations patients will not know."
          >
            <Input
              id="staff-headline"
              placeholder="Consultant Dermatologist & Dermatosurgeon"
              className={compactInput}
              {...register("onboarding.professionalHeadline")}
            />
          </Field>
          <Field
            label="Years in practice"
            htmlFor="staff-years"
            hint="Counted from the council registration year, editable if trained elsewhere."
            error={yearsError}
          >
            <Input
              id="staff-years"
              inputMode="numeric"
              placeholder="12"
              aria-invalid={Boolean(yearsError)}
              className={cn(compactInput, yearsError && invalidInputClass)}
              {...register("onboarding.yearsInPractice")}
            />
          </Field>
        </FieldRow>
      </Fieldset>

      <Fieldset legend="About">
        <Field label="Profile summary" htmlFor="staff-summary">
          <Textarea
            id="staff-summary"
            rows={4}
            maxLength={PROFILE_SUMMARY_LIMIT}
            placeholder="Two or three sentences: what this member treats, how they approach it, anything a nervous first-time patient would want to know."
            className="min-h-[76px] resize-y rounded-md border-border bg-background px-2.5 py-2 text-[13px] leading-[1.5] [overflow-wrap:anywhere]"
            {...register("onboarding.profileSummary")}
          />
          <span
            className={cn(
              "self-end font-mono text-[10.5px]",
              summary.length >= PROFILE_SUMMARY_LIMIT
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {summary.length}/{PROFILE_SUMMARY_LIMIT}
          </span>
        </Field>
      </Fieldset>

      <Fieldset legend="What this member treats">
        <Field
          label="Conditions and concerns"
          hint="These are the search filters on the booking page. Pick what this member genuinely wants to be referred for."
          className="mb-3"
        >
          <ChipGroup
            options={CONDITION_OPTIONS.map((value) => ({
              value,
              label: value,
            }))}
            selected={conditions}
            onToggle={(value) =>
              toggleFrom("onboarding.conditionsTreated", conditions, value)
            }
          />
        </Field>

        <Field label="Languages consulted in">
          <ChipGroup
            options={CONSULT_LANGUAGE_OPTIONS.map((value) => ({
              value,
              label: value,
            }))}
            selected={languages}
            onToggle={(value) =>
              toggleFrom("onboarding.consultationLanguages", languages, value)
            }
          />
        </Field>
      </Fieldset>

      <Fieldset legend="Standing and recognition">
        <p className="mb-2 text-[11.5px] font-medium text-foreground/80">
          Professional memberships
        </p>
        <RepeatHead
          columns={["Body", "Membership number", "Member since", ""]}
          className={MEMBERSHIP_GRID}
        />
        {memberships.fields.length === 0 ? (
          <EmptyRowsNote>None added.</EmptyRowsNote>
        ) : null}
        {memberships.fields.map((field, index) => (
          <RepeatRow
            key={field.id}
            className={MEMBERSHIP_GRID}
            onRemove={() => memberships.remove(index)}
            removeLabel="Remove membership"
          >
            <Input
              placeholder="IADVL"
              className={compactInput}
              {...register(`onboarding.memberships.${index}.body`)}
            />
            <Input
              className={compactInput}
              {...register(`onboarding.memberships.${index}.membershipNumber`)}
            />
            <Input
              inputMode="numeric"
              placeholder="2015"
              aria-invalid={Boolean(
                fieldErrorMessage(
                  errors,
                  `onboarding.memberships.${index}.memberSince`,
                ),
              )}
              className={cn(
                compactInput,
                fieldErrorMessage(
                  errors,
                  `onboarding.memberships.${index}.memberSince`,
                ) && invalidInputClass,
              )}
              {...register(`onboarding.memberships.${index}.memberSince`)}
            />
          </RepeatRow>
        ))}
        {memberships.fields.map((field, index) => {
          const message = fieldErrorMessage(
            errors,
            `onboarding.memberships.${index}.memberSince`,
          );
          return message ? (
            <p
              key={`${field.id}-error`}
              role="alert"
              className="mb-2 text-[11px] leading-[1.45] text-destructive"
            >
              {memberships.fields.length > 1
                ? `Membership ${index + 1}: ${message}`
                : message}
            </p>
          ) : null;
        })}
        <div className="mb-4">
          <AddRowButton onClick={() => memberships.append(emptyMembership())}>
            Add membership
          </AddRowButton>
        </div>

        <FieldRow>
          <Field label="Selected publications or talks">
            <Textarea
              rows={3}
              placeholder="One per line. Keep to work a patient would find reassuring."
              className="min-h-[76px] resize-y rounded-md border-border bg-background px-2.5 py-2 text-[13px] leading-[1.5] [overflow-wrap:anywhere]"
              {...register("onboarding.publications")}
            />
          </Field>
          <Field label="Awards and recognitions">
            <Textarea
              rows={3}
              placeholder="One per line."
              className="min-h-[76px] resize-y rounded-md border-border bg-background px-2.5 py-2 text-[13px] leading-[1.5] [overflow-wrap:anywhere]"
              {...register("onboarding.awards")}
            />
          </Field>
        </FieldRow>

        <p className="mb-2 text-[11.5px] font-medium text-foreground/80">
          Professional profile links
        </p>
        <RepeatHead columns={["Site", "Address", ""]} className={LINK_GRID} />
        {links.fields.length === 0 ? (
          <EmptyRowsNote>None added.</EmptyRowsNote>
        ) : null}
        {links.fields.map((field, index) => (
          <RepeatRow
            key={field.id}
            className={LINK_GRID}
            onRemove={() => links.remove(index)}
            removeLabel="Remove link"
          >
            <Controller
              control={control}
              name={`onboarding.profileLinks.${index}.site`}
              render={({ field: siteField }) => (
                <Select
                  value={siteField.value}
                  onValueChange={siteField.onChange}
                >
                  <SelectTrigger
                    className={compactSelectTrigger}
                    aria-label="Site"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROFILE_LINK_SITE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <div className="min-w-0">
              <Input
                placeholder="https://"
                className={compactInput}
                aria-invalid={Boolean(
                  errors.onboarding?.profileLinks?.[index]?.url,
                )}
                {...register(`onboarding.profileLinks.${index}.url`)}
              />
              {errors.onboarding?.profileLinks?.[index]?.url?.message ? (
                <p className="mt-1 text-[11px] text-destructive">
                  {errors.onboarding.profileLinks[index]?.url?.message}
                </p>
              ) : null}
            </div>
          </RepeatRow>
        ))}
        <div className="mb-2">
          <AddRowButton onClick={() => links.append(emptyProfileLink())}>
            Add link
          </AddRowButton>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Professional links only. Personal social accounts are not published.
        </p>
      </Fieldset>
    </>
  );
}
