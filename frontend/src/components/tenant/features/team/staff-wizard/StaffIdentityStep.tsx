"use client";

import { Controller, UseFormReturn } from "react-hook-form";
import { ImageIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PasswordInput } from "@/components/ui/password-input";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import {
  GENDER_OPTIONS,
  STAFF_UI_LANGUAGE_OPTIONS,
  RELATIONSHIP_OPTIONS,
} from "../staff-onboarding.constants";
import {
  Field,
  FieldRow,
  Fieldset,
  UploadRow,
  compactInput,
  compactSelectTrigger,
} from "./fields";

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  isEditing: boolean;
  onPhoneChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onEmergencyPhoneChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  /**
   * The member completing their own onboarding from an emailed link: the
   * email is the login ID the clinic set, and the password is chosen on the
   * last step rather than given as a temporary one here.
   */
  selfService?: boolean;
  /** Whether patients can book this member; the name hints follow it. */
  bookable?: boolean;
}

export function StaffIdentityStep({
  form,
  isEditing,
  onPhoneChange,
  onEmergencyPhoneChange,
  selfService = false,
  bookable = true,
}: Props) {
  const {
    control,
    register,
    formState: { errors },
  } = form;

  return (
    <>
      <Fieldset legend="Verified contact">
        <FieldRow>
          <Field
            label="Mobile number"
            htmlFor="staff-phone"
            marker="Private"
            hint="Used for the one-time password on first sign-in."
            error={errors.phoneNumber?.message}
          >
            <Input
              id="staff-phone"
              placeholder="+91 98XXX XXXXX"
              className={compactInput}
              {...register("phoneNumber", { onChange: onPhoneChange })}
            />
          </Field>
          <Field
            label="Work email"
            htmlFor="staff-email"
            required
            marker="Private"
            hint={
              selfService
                ? "Set by your clinic. This is your login ID."
                : "Used for rota, payslips and password reset. This is the login ID."
            }
            error={errors.email?.message}
          >
            <Input
              id="staff-email"
              type="email"
              placeholder="name@clinic.com"
              className={
                selfService
                  ? `${compactInput} bg-muted text-muted-foreground`
                  : compactInput
              }
              readOnly={selfService}
              {...register("email")}
            />
          </Field>
        </FieldRow>
      </Fieldset>

      <Fieldset legend="Name and photo">
        <FieldRow>
          <Field
            label="Full legal name"
            htmlFor="staff-full-name"
            required
            marker="Private"
            hint={
              bookable
                ? "As on the council registration."
                : "As on the registration certificate."
            }
            error={errors.fullName?.message}
          >
            <Input
              id="staff-full-name"
              placeholder={
                bookable
                  ? "As on the council registration"
                  : "As on the registration certificate"
              }
              className={compactInput}
              {...register("fullName")}
            />
          </Field>
          <Field
            label="Display name"
            htmlFor="staff-display-name"
            hint={
              bookable
                ? "Exactly how patients see this member when booking."
                : undefined
            }
          >
            <Input
              id="staff-display-name"
              placeholder="Dr. Neha Gupta"
              className={compactInput}
              {...register("onboarding.displayName")}
            />
          </Field>
        </FieldRow>

        <FieldRow columns={3}>
          <Field
            label="Gender"
            hint="Shown only if allowed — some patients request a female or male practitioner."
          >
            <Controller
              control={control}
              name="onboarding.gender"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {GENDER_OPTIONS.map((option) => (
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
            label="Date of birth"
            htmlFor="staff-dob"
            marker="Private"
            error={errors.onboarding?.dateOfBirth?.message}
          >
            {/* `max` stops the picker offering a future year at all — it was
                listing 2027 through 2030 — and the schema refuses one that is
                typed or pasted past it, since `max` only constrains the
                widget. */}
            <Input
              id="staff-dob"
              type="date"
              max={getTodayIsoDate()}
              className={compactInput}
              {...register("onboarding.dateOfBirth")}
            />
          </Field>
          {/* The language the platform speaks back to this member, kept beside
              the other things that describe the person rather than the job. */}
          <Field label="Preferred language for the app">
            <Controller
              control={control}
              name="onboarding.uiLanguage"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {STAFF_UI_LANGUAGE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </Field>
          {selfService ? null : (
            <Field
              label="Temporary password"
              htmlFor="staff-password"
              required={!isEditing}
              hint={
                isEditing
                  ? "Leave blank to keep the current password."
                  : "Used for first sign-in. It can be changed after signing in."
              }
              error={errors.password?.message}
            >
              <Controller
                control={control}
                name="password"
                render={({ field }) => (
                  <PasswordInput
                    id="staff-password"
                    placeholder="Minimum 8 characters"
                    className={compactInput}
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    onBlur={field.onBlur}
                  />
                )}
              />
            </Field>
          )}
        </FieldRow>

        <UploadRow
          icon={<ImageIcon className="size-4" />}
          title="Profile photograph"
          kind="profile_photograph"
          description="Square, at least 600×600 px, plain background, clinic coat. Max 5 MB."
          disabledReason="Documents can be added once the staff member is saved."
        />
      </Fieldset>

      <Fieldset legend="Emergency contact">
        <FieldRow columns={3}>
          <Field label="Name" htmlFor="staff-emergency-name" marker="Private">
            <Input
              id="staff-emergency-name"
              className={compactInput}
              {...register("emergencyContactName")}
            />
          </Field>
          <Field label="Relationship" marker="Private">
            <Controller
              control={control}
              name="emergencyContactRelation"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                >
                  <SelectTrigger className={compactSelectTrigger}>
                    <SelectValue placeholder="Select" />
                  </SelectTrigger>
                  <SelectContent>
                    {RELATIONSHIP_OPTIONS.map((option) => (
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
            label="Mobile"
            htmlFor="staff-emergency-phone"
            marker="Private"
            error={errors.emergencyContactPhone?.message}
          >
            <Input
              id="staff-emergency-phone"
              className={compactInput}
              {...register("emergencyContactPhone", {
                onChange: onEmergencyPhoneChange,
              })}
            />
          </Field>
        </FieldRow>
      </Fieldset>
    </>
  );
}
