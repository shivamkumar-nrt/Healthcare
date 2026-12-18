"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Controller,
  useForm,
  type FieldErrors,
  type Path,
} from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, Link2Off, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { cn } from "@/components/ui/utils";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
} from "@/lib/phone-format";
import type {
  AssignableBranch,
  AssignableDepartment,
  AssignableRole,
} from "@/services/users.service";
import {
  staffSelfOnboardingService,
  type SelfOnboardingSession,
} from "@/services/staff-self-onboarding.service";
import {
  emptyStaffFormValues,
  getClinicianCredentialErrors,
  getStepBlockers,
  getDoctorRequiredFieldErrors,
  isDoctorRoleName,
  staffCategoryForRoleName,

  resolveStaffApiValidationFields,
  resolveStaffErrorStep,
  toStaffFormValues,
} from "../staff-form";
import {
  emptyStaffOnboardingValues,
  fromStaffOnboardingDetail,
  getStepFormatErrors,
  isBookableCategory,
  staffWizardSchema,
  type StaffOnboardingDetail,
  type StaffWizardValues,
} from "../staff-onboarding.schema";
import {
  STAFF_WIZARD_STEPS,
  type StaffWizardStepId,
  stepHeading,
} from "../staff-onboarding.constants";
import {
  resolveSlotStep,
  toStaffSchedulePayload,
  validateWeek,
} from "../staff-schedule.helpers";
import {
  buildSelfOnboardingPasswordSchema,
  readOnboardingToken,
  toSelfOnboardingPayload,
  type SelfOnboardingPasswordValues,
} from "../staff-self-onboarding.helpers";
import { describePasswordPolicy } from "@/lib/password-policy";
import { StaffIdentityStep } from "../staff-wizard/StaffIdentityStep";
import { StaffRoleStep } from "../staff-wizard/StaffRoleStep";
import { StaffCredentialsStep } from "../staff-wizard/StaffCredentialsStep";
import { StaffBookingStep } from "../staff-wizard/StaffBookingStep";
import { StaffPublicProfileStep } from "../staff-wizard/StaffPublicProfileStep";
import { StaffConsentStep } from "../staff-wizard/StaffConsentStep";
import { StaffWizardPreview } from "../staff-wizard/StaffWizardPreview";
import { StaffDocumentsProvider } from "../staff-wizard/staff-documents-context";
import { selfStaffDocumentsApi } from "@/services/staff-documents.service";
import {
  Field,
  FieldRow,
  Fieldset,
  compactInput,
} from "../staff-wizard/fields";

type ClinicStandards = Record<
  string,
  {
    numericValue: number | null;
    unit: string | null;
    textValue: string | null;
    isLocked: boolean;
  }
>;

/** The message stored at a dotted path in a react-hook-form error tree. */
function errorMessageAt(node: unknown, path: string): string | null {
  let current: unknown = node;
  for (const key of path.split(".")) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[key];
  }
  const message = (current as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : null;
}

/** Every leaf path in a react-hook-form error tree. */
function collectErrorPaths(node: unknown, prefix = ""): string[] {
  if (!node || typeof node !== "object") return [];
  const record = node as Record<string, unknown>;
  if (typeof record.message === "string" && prefix) return [prefix];
  return Object.entries(record).flatMap(([key, value]) =>
    collectErrorPaths(value, prefix ? `${prefix}.${key}` : key),
  );
}

/**
 * The staff member's own onboarding, opened from the emailed link.
 *
 * The same steps as the administrator's wizard, on a page of its own. Role,
 * designation and posting were set by the clinic and are shown read-only; the
 * member fills in the rest, sets a password on the last step and submits. An
 * administrator then approves them, and only then can they sign in.
 */
export function StaffSelfOnboardingPage() {
  const searchParams = useSearchParams();
  const token = readOnboardingToken(searchParams);

  const [session, setSession] = useState<SelfOnboardingSession | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [activeStep, setActiveStep] = useState<StaffWizardStepId>("identity");
  const [clinicStandards, setClinicStandards] = useState<ClinicStandards>({});

  const form = useForm<StaffWizardValues>({
    resolver: zodResolver(staffWizardSchema),
    defaultValues: {
      ...emptyStaffFormValues,
      onboarding: emptyStaffOnboardingValues(),
    },
  });
  const { handleSubmit, reset, setError, clearErrors, watch, getValues } =
    form;

  // A field's error goes as soon as the member changes it, rather than
  // lingering until the next Continue.
  useEffect(() => {
    const subscription = watch((_values, { name }) => {
      if (name) clearErrors(name);
    });
    return () => subscription.unsubscribe();
  }, [watch, clearErrors]);

  // The clinic's policy arrives with the session; the resolver reads the
  // current schema so the rule in force is the one the server will apply.
  const passwordPolicy = session?.passwordPolicy ?? null;
  // Back for corrections: the member set a password on the first submit, so
  // the last step offers to change it rather than asking for it again.
  const passwordAlreadySet = session?.passwordSet === true;
  const passwordSchemaRef = useRef(buildSelfOnboardingPasswordSchema(null));
  useEffect(() => {
    passwordSchemaRef.current = buildSelfOnboardingPasswordSchema(
      passwordPolicy,
      { optional: passwordAlreadySet },
    );
  }, [passwordPolicy, passwordAlreadySet]);
  const passwordForm = useForm<SelfOnboardingPasswordValues>({
    resolver: (values, context, options) =>
      zodResolver(passwordSchemaRef.current)(values, context, options),
    defaultValues: { password: "", confirmPassword: "" },
  });

  const onboarding = watch("onboarding");
  const fullName = watch("fullName");
  const consultationFee = watch("consultationFee");
  const branchIds = watch("branchIds");

  const staff = session?.staff;
  const reviewDetail = staff?.staffOnboarding as
    | {
        onboardingReviewOutcome?: string | null;
        onboardingReviewNote?: string | null;
      }
    | null
    | undefined;
  const correctionNote =
    reviewDetail?.onboardingReviewOutcome === "correction"
      ? reviewDetail.onboardingReviewNote?.trim() || null
      : null;

  const documentsApi = useMemo(
    () => (token ? selfStaffDocumentsApi(token) : null),
    [token],
  );
  const roles = useMemo<AssignableRole[]>(
    () =>
      staff?.roleId
        ? [
            {
              id: staff.roleId,
              name: staff.roleName ?? "",
              description: null,
              isPrimary: 0,
              // Only shown as the locked role; self-onboarding is the EMR staff flow.
              scope: "emr",
            },
          ]
        : [],
    [staff],
  );
  const branches = useMemo<AssignableBranch[]>(
    () =>
      (staff?.branches ?? []).map((branch) => ({
        id: branch.id,
        name: branch.name,
        code: null,
        isPrimary: branch.isPrimary,
      })),
    [staff],
  );
  const departments = useMemo<AssignableDepartment[]>(
    () =>
      (session?.departments ?? []).map(
        (department) => department as AssignableDepartment,
      ),
    [session],
  );

  const isDoctor =
    isDoctorRoleName(staff?.roleName) ||
    isBookableCategory(onboarding.staffCategory);
  /** Therapists work procedures only, so all their sittings are procedure sittings. */
  const isTherapist =
    (staff?.roleName ?? "").trim().toLowerCase() === "therapist" ||
    onboarding.staffCategory === "therapist";

  // The staff category follows the role the clinic gave; there is no picker.
  const derivedStaffCategory = staffCategoryForRoleName(
    staff?.roleName,
    onboarding.staffCategory,
  );
  useEffect(() => {
    if (staff?.roleName && derivedStaffCategory !== onboarding.staffCategory) {
      form.setValue("onboarding.staffCategory", derivedStaffCategory);
    }
  }, [derivedStaffCategory, form, onboarding.staffCategory, staff?.roleName]);

  const visibleSteps = useMemo(
    () =>
      STAFF_WIZARD_STEPS.filter((step) =>
        step.id === "booking" || step.id === "profile" ? isDoctor : true,
      ),
    [isDoctor],
  );
  const activeIndex = visibleSteps.findIndex((step) => step.id === activeStep);
  const currentStep = visibleSteps[activeIndex] ?? visibleSteps[0];
  const isLastStep = activeIndex === visibleSteps.length - 1;
  const branchName =
    branches.find((branch) => branch.id === branchIds[0])?.name ?? "";

  useEffect(() => {
    if (!visibleSteps.some((step) => step.id === activeStep)) {
      setActiveStep("identity");
    }
  }, [activeStep, visibleSteps]);

  const load = useCallback(async () => {
    if (!token) {
      setLoadError(
        "This onboarding link is incomplete. Open the link from your email again.",
      );
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await staffSelfOnboardingService.getSession(token);
      const user = data.staff as Parameters<
        typeof fromStaffOnboardingDetail
      >[0];
      const detail = user.staffOnboarding as
        StaffOnboardingDetail | null | undefined;
      setClinicStandards(
        Object.fromEntries(
          (detail?.clinicSlotStandards ?? []).map((rule) => [
            rule.ruleKey,
            {
              numericValue: rule.numericValue,
              unit: rule.unit,
              textValue: rule.textValue,
              isLocked: rule.isLocked,
            },
          ]),
        ),
      );
      reset({
        ...toStaffFormValues(user),
        onboarding: fromStaffOnboardingDetail(user),
      });
      setSession(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? error.message
          : "This onboarding link could not be opened.",
      );
    } finally {
      setLoading(false);
    }
  }, [reset, token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handlePhoneChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    // The clinic's number format is not readable without signing in; the
    // server accepts Indian numbers, so that is the format offered here.
    event.target.value = formatPhoneForInput(event.target.value, "INR");
  };

  const showServerError = (message: string) => {
    const fields = resolveStaffApiValidationFields(message);
    for (const field of fields) {
      setError(field, { type: "server", message });
    }
    if (message.toLowerCase().includes("password")) {
      passwordForm.setError("password", { type: "server", message });
      setActiveStep(visibleSteps[visibleSteps.length - 1].id);
    } else if (fields.length > 0) {
      const target = resolveStaffErrorStep(fields);
      if (target) setActiveStep(target.step as StaffWizardStepId);
    }
    toast.error(message);
  };

  const onInvalid = (formErrors: FieldErrors<StaffWizardValues>) => {
    const paths = collectErrorPaths(formErrors);
    const target = paths.length > 0 ? resolveStaffErrorStep(paths) : null;
    if (target) setActiveStep(target.step as StaffWizardStepId);
    // Name the problem: a field whose step shows no message would otherwise
    // leave the member with nothing to fix.
    toast.error(
      (paths[0] && errorMessageAt(formErrors, target?.field ?? paths[0])) ||
        "Please complete the highlighted fields",
    );
  };

  /** Both numbers, checked before the round trip as the admin's form does. */
  const hasInvalidPhone = (values: StaffWizardValues): boolean => {
    const bad = (
      [
        ["phoneNumber", values.phoneNumber],
        ["emergencyContactPhone", values.emergencyContactPhone],
      ] as const
    ).filter(([, value]) => !isOptionalPhoneValidForCurrency(value, "INR"));
    for (const [field] of bad) {
      setError(field, {
        type: "manual",
        message: "Enter a valid phone number",
      });
    }
    if (bad.length > 0) {
      setActiveStep("identity");
      toast.error("Enter a valid phone number");
    }
    return bad.length > 0;
  };

  /**
   * The weekly timings, as the doctor's consultation schedule; undefined for
   * staff who are not booked, and null when a day needs fixing first.
   */
  const buildSchedule = (
    values: StaffWizardValues,
  ): Record<string, unknown> | undefined | null => {
    if (!isDoctor) return undefined;
    const slotStep = resolveSlotStep(
      values.onboarding.slotRules,
      clinicStandards,
    );
    const problems = validateWeek(
      values.onboarding.weeklySchedule,
      slotStep.slotMinutes,
    );
    if (problems.length > 0) {
      setActiveStep("booking");
      toast.error(`${problems[0].day}: ${problems[0].message}`);
      return null;
    }
    return toStaffSchedulePayload(values.onboarding, slotStep, {
      procedureOnly: isTherapist,
    });
  };

  /**
   * Save progress, as in the administrator's wizard: the step is checked,
   * saved, and the member is taken on to the next one. The last step has only
   * Submit.
   */
  const saveProgress = async (values: StaffWizardValues) => {
    if (!token || hasInvalidPhone(values)) return;
    if (blockIfStepsIncomplete([activeStep])) return;
    const schedule = buildSchedule(values);
    if (schedule === null) return;
    setSaving("draft");
    try {
      await staffSelfOnboardingService.saveProgress(
        token,
        toSelfOnboardingPayload(values, schedule),
      );
      toast.success("Progress saved. You can come back to this link later.");
      const next = visibleSteps[activeIndex + 1];
      if (next) {
        setActiveStep(next.id);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (error) {
      showServerError(
        error instanceof Error ? error.message : "Failed to save progress",
      );
    } finally {
      setSaving(null);
    }
  };

  /** The same checks the administrator's wizard runs before a submit. */
  const findSubmitBlocker = (values: StaffWizardValues): boolean => {
    const doctorErrors = getDoctorRequiredFieldErrors(values, isDoctor);
    const credentialErrors = getClinicianCredentialErrors(
      {
        undergraduate: values.onboarding.undergraduate,
        highestQualification: values.onboarding.highestQualification,
        councilRegistrations: values.onboarding.councilRegistrations,
        yearsInPractice: values.onboarding.yearsInPractice,
      },
      isDoctor,
      values.onboarding.staffCategory,
    );
    const entries = [
      ...Object.entries(doctorErrors),
      ...Object.entries(credentialErrors),
    ];
    if (entries.length === 0) return false;
    for (const [field, message] of entries) {
      setError(field as Path<StaffWizardValues>, { type: "manual", message });
    }
    const target = resolveStaffErrorStep(entries.map(([field]) => field));
    if (target) setActiveStep(target.step as StaffWizardStepId);
    toast.error(entries[0][1]);
    return true;
  };

  const submit = async (values: StaffWizardValues) => {
    if (!token) return;
    clearErrors("root");
    if (hasInvalidPhone(values) || findSubmitBlocker(values)) return;
    const schedule = buildSchedule(values);
    if (schedule === null) return;

    const passwordOk = await passwordForm.trigger();
    if (!passwordOk) {
      toast.error(
        passwordAlreadySet
          ? "Fix the new password, or clear both boxes to keep your current one"
          : "Set your password to finish",
      );
      return;
    }

    setSaving("submit");
    try {
      await staffSelfOnboardingService.submit(
        token,
        toSelfOnboardingPayload(values, schedule),
        passwordForm.getValues("password") || undefined,
      );
      setSubmitted(true);
    } catch (error) {
      showServerError(
        error instanceof Error ? error.message : "Failed to submit onboarding",
      );
    } finally {
      setSaving(null);
    }
  };

  /**
   * Refuses to move past a step that still misses something required: the
   * error goes on the field, the member stays (or is taken back) to that step,
   * and the toast names it. Continue used to move on regardless, so a doctor
   * found out about a missing council registration only at Submit.
   */
  const blockIfStepsIncomplete = (stepIds: StaffWizardStepId[]): boolean => {
    // Missing required fields, and anything typed in a form the server
    // would refuse (a year of "12.5"), both keep the member on the step.
    const blockers = Object.entries({
      ...getStepFormatErrors(getValues(), stepIds),
      ...getStepBlockers(getValues(), isDoctor, stepIds),
    });
    if (blockers.length === 0) return false;
    const target = resolveStaffErrorStep(blockers.map(([field]) => field));
    const staysOnStep = !target || target.step === activeStep;
    blockers.forEach(([field, message], index) => {
      // Take the member to the first missing field when it is on screen;
      // the step they are sent back to opens at its top instead.
      setError(
        field as Path<StaffWizardValues>,
        { type: "manual", message },
        { shouldFocus: staysOnStep && index === 0 },
      );
    });
    if (!staysOnStep && target) {
      setActiveStep(target.step as StaffWizardStepId);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    toast.error(blockers[0][1]);
    return true;
  };

  const goToStep = (direction: -1 | 1) => {
    const next = activeIndex + direction;
    if (next >= 0 && next < visibleSteps.length) {
      if (direction === 1 && blockIfStepsIncomplete([activeStep])) return;
      setActiveStep(visibleSteps[next].id);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  /** A tab further on is reached only once the steps before it are done. */
  const openStep = (stepId: StaffWizardStepId) => {
    const targetIndex = visibleSteps.findIndex((step) => step.id === stepId);
    if (
      targetIndex > activeIndex &&
      blockIfStepsIncomplete(
        visibleSteps.slice(activeIndex, targetIndex).map((step) => step.id),
      )
    ) {
      return;
    }
    setActiveStep(stepId);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (loadError || !session) {
    return (
      <MessageScreen
        icon={<Link2Off className="size-6 text-muted-foreground" />}
        title="This link cannot be used"
        body={loadError ?? "This onboarding link could not be opened."}
      />
    );
  }

  if (submitted) {
    return (
      <MessageScreen
        icon={<CheckCircle2 className="size-6 text-primary" />}
        title="Onboarding submitted"
        body={`Thank you. ${session.clinicName} will review your details. Once an administrator approves them you can sign in with ${session.staff.email} and ${
          passwordAlreadySet && !passwordForm.getValues("password")
            ? "your password"
            : "the password you just set"
        }.`}
      />
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-4 py-3.5 sm:px-6">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Staff onboarding · {session.clinicName}
            </p>
            <h1 className="mt-0.5 truncate text-[15px] font-medium">
              Complete your profile
            </h1>
          </div>
          <div className="ml-auto hidden text-right sm:block">
            <p className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">
              Status
            </p>
            <p className="text-xs">Not submitted</p>
          </div>
        </div>
        <div className="h-[3px] bg-gradient-to-r from-primary via-primary/40 to-primary/70" />
      </header>

      <StaffDocumentsProvider api={documentsApi!}>
        <form
          onSubmit={handleSubmit(submit, onInvalid)}
          className="mx-auto grid max-w-[1320px] grid-cols-1 gap-6 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]"
        >
          <div className="min-w-0">
            {correctionNote ? (
              // Sent back by the clinic: what to fix, at the top of the form.
              <div className="mb-4 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900 dark:border-orange-900/40 dark:bg-orange-900/10 dark:text-orange-300">
                <p className="font-semibold">
                  The clinic has asked for changes before approving
                </p>
                <p className="mt-1 whitespace-pre-line">{correctionNote}</p>
                <p className="mt-1 text-xs opacity-80">
                  Make the changes and submit again.
                </p>
              </div>
            ) : null}
            <nav className="mb-4 flex flex-wrap gap-1.5">
              {visibleSteps.map((step, index) => {
                const isActive = step.id === activeStep;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => openStep(step.id)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-[7px] border px-3 py-2 text-xs font-medium transition-colors",
                      isActive
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-muted-foreground hover:border-primary/40",
                    )}
                  >
                    <span
                      className={cn(
                        "font-mono text-[10px]",
                        isActive
                          ? "text-primary-foreground/70"
                          : "text-primary/70",
                      )}
                    >
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    {step.label}
                  </button>
                );
              })}
            </nav>

            <div className="rounded-[11px] border border-border bg-card px-4 py-5 sm:px-6">
              <h2 className="text-base font-semibold">
                {stepHeading(currentStep, isDoctor).title}
              </h2>
              <p className="mt-1 mb-4 text-[12.5px] leading-[1.5] text-muted-foreground">
                {stepHeading(currentStep, isDoctor).description}
              </p>

              {activeStep === "identity" ? (
                <StaffIdentityStep
                  form={form}
                  isEditing={false}
                  selfService
                  bookable={isDoctor}
                  onPhoneChange={handlePhoneChange}
                  onEmergencyPhoneChange={handlePhoneChange}
                />
              ) : null}
              {activeStep === "role" ? (
                <StaffRoleStep
                  form={form}
                  roles={roles}
                  departments={departments}
                  branches={branches}
                  managers={[]}
                  isDoctor={isDoctor}
                  selfService
                />
              ) : null}
              {activeStep === "credentials" ? (
                <StaffCredentialsStep
                  form={form}
                  isEditing={false}
                  staffCategory={onboarding.staffCategory}
                />
              ) : null}
              {activeStep === "booking" ? (
                <StaffBookingStep
                  form={form}
                  procedureOnly={isTherapist}
                  branches={branches}
                  clinicStandards={clinicStandards}
                />
              ) : null}
              {activeStep === "profile" ? (
                <StaffPublicProfileStep form={form} />
              ) : null}
              {activeStep === "consent" ? (
                <StaffConsentStep form={form} bookable={isDoctor} />
              ) : null}

              {isLastStep ? (
                <Fieldset
                  legend={
                    passwordAlreadySet
                      ? "Change password (optional)"
                      : "Your password"
                  }
                >
                  <FieldRow>
                    <Field
                      label={passwordAlreadySet ? "New password" : "Password"}
                      htmlFor="self-password"
                      required={!passwordAlreadySet}
                      hint={`${
                        passwordAlreadySet
                          ? "You already set a password. Leave both boxes empty to keep it."
                          : "You will sign in with your work email and this password once approved."
                      }${
                        passwordPolicy ? ` ${describePasswordPolicy(passwordPolicy)}` : ""
                      }`}
                      error={passwordForm.formState.errors.password?.message}
                    >
                      <Controller
                        control={passwordForm.control}
                        name="password"
                        render={({ field }) => (
                          <PasswordInput
                            id="self-password"
                            placeholder={`Minimum ${passwordPolicy?.minPasswordLength ?? 8} characters`}
                            autoComplete="new-password"
                            className={compactInput}
                            value={field.value}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                          />
                        )}
                      />
                    </Field>
                    <Field
                      label={
                        passwordAlreadySet
                          ? "Confirm new password"
                          : "Confirm password"
                      }
                      htmlFor="self-password-confirm"
                      required={!passwordAlreadySet}
                      error={
                        passwordForm.formState.errors.confirmPassword?.message
                      }
                    >
                      <Controller
                        control={passwordForm.control}
                        name="confirmPassword"
                        render={({ field }) => (
                          <PasswordInput
                            id="self-password-confirm"
                            autoComplete="new-password"
                            className={compactInput}
                            value={field.value}
                            onChange={field.onChange}
                            onBlur={field.onBlur}
                          />
                        )}
                      />
                    </Field>
                  </FieldRow>
                </Fieldset>
              ) : null}
            </div>

            <footer className="mt-4 flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                disabled={activeIndex === 0}
                onClick={() => goToStep(-1)}
              >
                Back
              </Button>
              <span className="flex-1" />
              {isLastStep ? (
                <Button type="submit" disabled={saving !== null}>
                  {saving === "submit" ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 size-4" />
                  )}
                  Submit
                </Button>
              ) : (
                <Button
                  type="button"
                  disabled={saving !== null}
                  onClick={() => void handleSubmit(saveProgress, onInvalid)()}
                >
                  {saving === "draft" ? (
                    <Loader2 className="mr-2 size-4 animate-spin" />
                  ) : null}
                  Save progress
                </Button>
              )}
            </footer>
          </div>

          <aside className="hidden lg:block">
            <div className="sticky top-5">
              <StaffWizardPreview
                values={onboarding}
                fullName={fullName}
                branchName={branchName}
                consultationFee={consultationFee}
              />
            </div>
          </aside>
        </form>
      </StaffDocumentsProvider>
    </div>
  );
}

function MessageScreen({
  icon,
  title,
  body,
}: {
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-[11px] border border-border bg-card p-6 text-center">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-muted">
          {icon}
        </div>
        <h1 className="text-base font-semibold">{title}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {body}
        </p>
      </div>
    </div>
  );
}
