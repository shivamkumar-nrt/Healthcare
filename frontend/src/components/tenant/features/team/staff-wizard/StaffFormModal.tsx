"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm, type FieldErrors, type Path } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/components/ui/utils";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
} from "@/lib/phone-format";
import {
  AssignableBranch,
  AssignableDepartment,
  AssignableRole,
  usersService,
} from "@/services/users.service";
import {
  emptyStaffFormValues,
  getClinicianCredentialErrors,
  getStepBlockers,
  getDoctorRequiredFieldErrors,
  resolveStaffErrorStep,
  isDoctorRoleName,
  staffCategoryForRoleName,
  resolveStaffApiValidationFields,
  toStaffFormValues,
} from "../staff-form";
import {
  emptyStaffOnboardingValues,
  fromStaffOnboardingDetail,
  getStepFormatErrors,
  isBookableCategory,
  staffWizardSchema,
  toStaffOnboardingPayload,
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
import { StaffIdentityStep } from "./StaffIdentityStep";
import { StaffRoleStep } from "./StaffRoleStep";
import { StaffCredentialsStep } from "./StaffCredentialsStep";
import { StaffBookingStep } from "./StaffBookingStep";
import { StaffPublicProfileStep } from "./StaffPublicProfileStep";
import { StaffConsentStep } from "./StaffConsentStep";
import { StaffWizardPreview } from "./StaffWizardPreview";
import { StaffDocumentsProvider } from "./staff-documents-context";
import {
  StagedStaffDocumentsContext,
  type StagedStaffDocumentsValue,
} from "./staged-documents-context";
import {
  buildUploadQueue,
  stageDocument,
  summariseStagedUploads,
  unstageDocument,
  updateStagedDocument,
  uploadStagedDocuments,
  type StagedStaffDocument,
} from "../staff-staged-documents.helpers";
import { adminStaffDocumentsApi } from "@/services/staff-documents.service";
import { useAuth } from "@/contexts/AuthContext";
import { isTenantAdminRoleName } from "@/lib/tenant-admin-role";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null opens the form for a new staff member. */
  staffId: string | null;
  onSaved: () => void;
}

type ClinicStandards = Record<
  string,
  {
    numericValue: number | null;
    unit: string | null;
    textValue: string | null;
    isLocked: boolean;
  }
>;

/**
 * Every field path in a react-hook-form error tree, flattened.
 *
 * The tree is nested wherever the values are — `onboarding.undergraduate.title`
 * arrives three objects deep — and a leaf is recognised by carrying its own
 * `message`, which is what tells a real error apart from a branch on the way
 * to one.
 */
function collectErrorPaths(node: unknown, prefix = ""): string[] {
  if (!node || typeof node !== "object") {
    return [];
  }

  const record = node as Record<string, unknown>;
  if (typeof record.message === "string" && prefix) {
    return [prefix];
  }

  return Object.entries(record).flatMap(([key, value]) =>
    collectErrorPaths(value, prefix ? `${prefix}.${key}` : key),
  );
}

/** The message stored at a dotted path in that same tree. */
function errorMessageAt(node: unknown, path: string): string | null {
  let current: unknown = node;
  for (const key of path.split(".")) {
    if (!current || typeof current !== "object") {
      return null;
    }
    current = (current as Record<string, unknown>)[key];
  }

  return current &&
    typeof current === "object" &&
    typeof (current as { message?: unknown }).message === "string"
    ? (current as { message: string }).message
    : null;
}

/**
 * Documents need a saved record. A new member's form has none yet, so there
 * the chosen files are held (`staged`) and sent once the member is created.
 */
function MaybeDocumentsProvider({
  api,
  readOnly,
  staged,
  children,
}: {
  api: ReturnType<typeof adminStaffDocumentsApi> | null;
  readOnly: boolean;
  staged: StagedStaffDocumentsValue | null;
  children: React.ReactNode;
}) {
  if (api) {
    return (
      <StaffDocumentsProvider api={api} readOnly={readOnly}>
        {children}
      </StaffDocumentsProvider>
    );
  }
  return staged ? (
    <StagedStaffDocumentsContext.Provider value={staged}>
      {children}
    </StagedStaffDocumentsContext.Provider>
  ) : (
    <>{children}</>
  );
}

const buildDefaults = (): StaffWizardValues => ({
  ...emptyStaffFormValues,
  onboarding: emptyStaffOnboardingValues(),
});

export function StaffFormModal({
  open,
  onOpenChange,
  staffId,
  onSaved,
}: Props) {
  const phoneCurrency = useTenantPhoneCurrency();
  const isEditing = staffId !== null;
  const documentsApi = useMemo(
    () => (staffId ? adminStaffDocumentsApi(staffId) : null),
    [staffId],
  );

  const [activeStep, setActiveStep] = useState<StaffWizardStepId>("identity");
  const [roles, setRoles] = useState<AssignableRole[]>([]);
  const [departments, setDepartments] = useState<AssignableDepartment[]>([]);
  const [branches, setBranches] = useState<AssignableBranch[]>([]);
  const [managers, setManagers] = useState<{ id: string; name: string }[]>([]);
  const [clinicStandards, setClinicStandards] = useState<ClinicStandards>({});
  const [loading, setLoading] = useState(true);
  const { user: authUser, can } = useAuth();
  // View Details opens this same form, so saving (and changing documents) is
  // offered only to users the server would allow it for.
  const canSave = can("staff", isEditing ? "update" : "create");
  /** The record being edited, as loaded: whether it is the clinic owner, and its role. */
  const [loadedMember, setLoadedMember] = useState<{
    isTenantOwner: boolean;
    role: { id: string; name: string } | null;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  // A new member's documents, held until the member is created.
  const [stagedDocuments, setStagedDocuments] = useState<StagedStaffDocument[]>(
    [],
  );
  const [uploadingStaged, setUploadingStaged] = useState(false);
  const stagedIdRef = useRef(0);

  const stagedValue = useMemo<StagedStaffDocumentsValue | null>(
    () =>
      isEditing || !canSave
        ? null
        : {
            stagedOf: (kind) =>
              stagedDocuments.filter((item) => item.kind === kind),
            stage: (kind, title, file) => {
              stagedIdRef.current += 1;
              const id = `staged-${stagedIdRef.current}`;
              const next = stageDocument(stagedDocuments, {
                id,
                kind,
                title,
                file,
              });
              if (next.error) toast.error(next.error);
              else setStagedDocuments(next.list);
            },
            unstage: (id) =>
              setStagedDocuments((current) => unstageDocument(current, id)),
            busy: uploadingStaged,
          },
    [canSave, isEditing, stagedDocuments, uploadingStaged],
  );

  /** Closing is held back while a new member's documents are going up. */
  const requestOpenChange = (next: boolean) => {
    if (!next && uploadingStaged) {
      toast.info("Wait for the documents to finish uploading");
      return;
    }
    onOpenChange(next);
  };

  const form = useForm<StaffWizardValues>({
    resolver: zodResolver(staffWizardSchema),
    defaultValues: buildDefaults(),
  });

  const { handleSubmit, reset, setError, clearErrors, watch } = form;

  // A field's error goes as soon as it is changed, rather than lingering
  // until the next save.
  useEffect(() => {
    const subscription = watch((_values, { name }) => {
      if (name) clearErrors(name);
    });
    return () => subscription.unsubscribe();
  }, [watch, clearErrors]);

  /**
   * Which button was pressed. A draft saves whatever has been filled in so far;
   * submitting hands the record to an administrator for verification.
   */
  const [submitIntent, setSubmitIntent] = useState<"draft" | "submitted">(
    "draft",
  );

  const roleId = watch("roleId");
  const onboarding = watch("onboarding");
  const fullName = watch("fullName");
  const consultationFee = watch("consultationFee");
  const branchIds = watch("branchIds");

  const selectedRole = useMemo(
    () => roles.find((role) => role.id === roleId),
    [roleId, roles],
  );
  const isDoctor =
    isDoctorRoleName(selectedRole?.name) ||
    isBookableCategory(onboarding.staffCategory);
  /** Therapists work procedures only, so all their sittings are procedure sittings. */
  const isTherapist =
    (selectedRole?.name ?? "").trim().toLowerCase() === "therapist" ||
    onboarding.staffCategory === "therapist";

  /*
   * Whether this form may change the member's role. The server refuses the
   * same three cases; locking the field says so before anyone tries.
   */
  const roleLockReason = !isEditing
    ? null
    : loadedMember?.isTenantOwner
      ? "The clinic owner's role cannot be changed."
      : staffId && staffId === authUser?.id
        ? "You cannot change your own role. Use “Request role change” on My Profile."
        : authUser?.userType === "TENANT" &&
            !isTenantAdminRoleName(authUser.role?.name)
          ? "Only a Director can change a staff member's role."
          : null;

  // The staff category follows the system role; there is no picker for it.
  const derivedStaffCategory = staffCategoryForRoleName(
    selectedRole?.name,
    onboarding.staffCategory,
  );
  useEffect(() => {
    if (selectedRole && derivedStaffCategory !== onboarding.staffCategory) {
      form.setValue("onboarding.staffCategory", derivedStaffCategory);
    }
  }, [derivedStaffCategory, form, onboarding.staffCategory, selectedRole]);

  /** Booking and public profile only apply to patient-facing staff. */
  const visibleSteps = useMemo(
    () =>
      STAFF_WIZARD_STEPS.filter((step) => {
        if (step.id === "booking" || step.id === "profile") {
          return isDoctor;
        }
        return true;
      }),
    [isDoctor],
  );

  const branchName = useMemo(
    () => branches.find((branch) => branch.id === branchIds[0])?.name ?? "",
    [branchIds, branches],
  );

  const activeIndex = visibleSteps.findIndex((step) => step.id === activeStep);
  const currentStep = visibleSteps[activeIndex] ?? visibleSteps[0];

  // Keep the rail honest when a category change hides the step being viewed.
  useEffect(() => {
    if (!visibleSteps.some((step) => step.id === activeStep)) {
      setActiveStep("identity");
    }
  }, [activeStep, visibleSteps]);

  const loadMetadata = useCallback(async () => {
    const [roleItems, departmentItems, branchItems] = await Promise.all([
      usersService.getAssignableRoles(),
      usersService.getAssignableDepartments(),
      usersService.getAssignableBranches(),
    ]);
    setRoles(roleItems);
    setDepartments(departmentItems);
    setBranches(branchItems);
  }, []);

  const loadManagers = useCallback(async () => {
    try {
      const response = await usersService.getUsers(
        { status: "active" },
        { page: 1, pageSize: 100 },
      );
      setManagers(
        response.data
          .filter((user) => user.id !== staffId)
          .map((user) => ({
            id: user.id,
            name:
              [user.profile?.firstName, user.profile?.lastName]
                .filter(Boolean)
                .join(" ")
                .trim() || user.email,
          })),
      );
    } catch {
      // A missing manager list only removes an optional dropdown's options; the
      // rest of the form stays usable, so this is not surfaced as an error.
      setManagers([]);
    }
  }, [staffId]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      setActiveStep("identity");
      setLoadedMember(null);
      setStagedDocuments([]);
      try {
        await loadMetadata();
        await loadManagers();

        if (staffId) {
          const user = (await usersService.getUserById(staffId)) as Parameters<
            typeof fromStaffOnboardingDetail
          >[0];
          if (cancelled) return;
          const loaded = user as {
            isTenantOwner?: boolean;
            roleId?: string | null;
            roleName?: string | null;
          };
          setLoadedMember({
            isTenantOwner: loaded.isTenantOwner === true,
            role:
              loaded.roleId && loaded.roleName
                ? { id: loaded.roleId, name: loaded.roleName }
                : null,
          });

          const detail = user.staffOnboarding as
            StaffOnboardingDetail | null | undefined;
          if (detail?.clinicSlotStandards) {
            setClinicStandards(
              Object.fromEntries(
                detail.clinicSlotStandards.map((rule) => [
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
          }

          reset({
            ...toStaffFormValues(user),
            onboarding: fromStaffOnboardingDetail(user),
          });
        } else {
          reset(buildDefaults());
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load the staff form",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [loadManagers, loadMetadata, open, reset, staffId]);

  const handlePhoneChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
  };

  const applyApiValidationError = (message: string) => {
    const fields = resolveStaffApiValidationFields(message);
    for (const field of fields) {
      setError(field, { type: "server", message }, { shouldFocus: true });
    }
    // Open the step the refusal is about. Left where it was, the member stayed
    // on (say) Booking setup with the error on a field they could not see.
    const target = resolveStaffErrorStep(fields);
    if (target) {
      setActiveStep(target.step as StaffWizardStepId);
    }
    return fields.length > 0;
  };

  /**
   * A schema failure has to be shown, and shown where it happened.
   *
   * Without this the form simply did nothing: the resolver rejected, `onSubmit`
   * never ran, and the error landed on a field belonging to a step nobody was
   * looking at — no toast, no red field, a Save as draft button that answered
   * with silence. Now the first failing field decides which step opens, and its
   * own message is what the member is told.
   */
  const onInvalid = (formErrors: FieldErrors<StaffWizardValues>) => {
    const paths = collectErrorPaths(formErrors);
    const target = paths.length > 0 ? resolveStaffErrorStep(paths) : null;

    if (target) {
      setActiveStep(target.step as StaffWizardStepId);
      toast.error(
        errorMessageAt(formErrors, target.field) ??
          "Please complete the required fields before saving",
      );
      return;
    }

    toast.error("Please complete the required fields before saving");
  };

  const onSubmit = async (values: StaffWizardValues) => {
    clearErrors("root");

    const doctorFieldErrors = getDoctorRequiredFieldErrors(values, isDoctor);
    for (const [field, message] of Object.entries(doctorFieldErrors)) {
      setError(field as keyof StaffWizardValues, { type: "manual", message });
    }
    if (Object.keys(doctorFieldErrors).length > 0) {
      // Those fields all live on step 2, so send the member there rather than
      // leaving them on a step with no visible error.
      setActiveStep("role");
      toast.error("Please complete the required fields on Role & posting");
      return;
    }

    // Checked separately from the block above, and routed separately, because
    // a clinician's degree is collected on Credentials. Folding it into the
    // Role & posting gate is what used to open a step with every field filled
    // and an error naming none of them.
    //
    // On Save progress too. This form is the administrator's, and the server
    // holds every administrator save of a doctor to these fields, draft or
    // not. Skipping the check here sent Save progress to a refusal that left
    // the member on Booking setup with nothing written: the weekly timings
    // looked saved and the OPD calendar had no slots for the doctor.
    const credentialErrors = getClinicianCredentialErrors(
      {
        undergraduate: values.onboarding.undergraduate,
        highestQualification: values.onboarding.highestQualification,
        councilRegistrations: values.onboarding.councilRegistrations,
        yearsInPractice: values.onboarding.yearsInPractice,
      },
      isDoctor,
      // The Credentials step renders a different block per category, so
      // the category decides which field the refusal may name.
      values.onboarding.staffCategory,
    );
    const credentialErrorEntries = Object.entries(credentialErrors);
    if (credentialErrorEntries.length > 0) {
      for (const [field, message] of credentialErrorEntries) {
        setError(field as Path<StaffWizardValues>, {
          type: "manual",
          message,
        });
      }
      // These three do not share a step — the degree and the registration are
      // on Credentials, years in practice is on Public profile — so the step
      // is resolved from the field rather than assumed.
      const target = resolveStaffErrorStep(
        credentialErrorEntries.map(([field]) => field),
      );
      const first = target
        ? (credentialErrors[target.field] ?? credentialErrorEntries[0][1])
        : credentialErrorEntries[0][1];
      if (target) {
        setActiveStep(target.step as StaffWizardStepId);
      }
      toast.error(first);
      return;
    }

    if (!isEditing && !(values.password ?? "").trim()) {
      setError("password", {
        type: "manual",
        message: "Temporary password is required",
      });
      setActiveStep("identity");
      toast.error("Please enter a temporary password");
      return;
    }

    if (!isOptionalPhoneValidForCurrency(values.phoneNumber, phoneCurrency)) {
      setError("phoneNumber", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      setActiveStep("identity");
      toast.error("Enter a valid phone number");
      return;
    }

    const fullOnboarding = toStaffOnboardingPayload(
      values.onboarding,
      submitIntent,
    );
    const { onboardingStatus: _status, ...onboardingWithoutStatus } =
      fullOnboarding;
    void _status;
    // An existing member's status moves only through invite, submit and
    // approve. Saving here used to overwrite it: an approved doctor became
    // "draft" after Save progress, or "submitted" after Save changes.
    const onboardingPayload = isEditing
      ? (onboardingWithoutStatus as typeof fullOnboarding)
      : fullOnboarding;

    // A doctor's weekly timings are their consultation schedule; checked here
    // so a problem points at the day rather than coming back from the server.
    let staffOnboarding = onboardingPayload;
    if (isDoctor) {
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
        return;
      }
      staffOnboarding = {
        ...onboardingPayload,
        schedule: toStaffSchedulePayload(values.onboarding, slotStep, {
          procedureOnly: isTherapist,
        }),
      } as typeof onboardingPayload;
    }

    const basePayload = {
      fullName: values.fullName.trim(),
      email: values.email.trim(),
      phoneNumber: values.phoneNumber?.trim() || undefined,
      bio: values.bio?.trim() || undefined,
      isActive: values.isActive,
      roleId: values.roleId,
      departmentId: values.departmentId || undefined,
      branchId: values.branchId || undefined,
      branchIds: values.branchIds,
      // Sent explicitly now. Leaving it out made the server fall back to
      // branchIds[0], so chip order silently decided where someone was posted.
      primaryBranchId: values.primaryBranchId || undefined,
      designation: values.designation?.trim() || undefined,
      specialization: values.specialization?.trim() || undefined,
      licenseNo: values.licenseNo?.trim() || undefined,
      qualification: values.qualification?.trim() || undefined,
      experience: values.experience?.trim() || undefined,
      consultationFee: values.consultationFee?.trim() || undefined,
      workingDays: values.workingDays?.trim() || undefined,
      workingHours: values.workingHours?.trim() || undefined,
      emergencyContactName: values.emergencyContactName?.trim() || undefined,
      emergencyContactPhone: values.emergencyContactPhone?.trim() || undefined,
      emergencyContactRelation:
        values.emergencyContactRelation?.trim() || undefined,
      staffOnboarding,
    };

    setSaving(true);
    try {
      if (isEditing && staffId) {
        await usersService.updateUser(staffId, {
          ...basePayload,
          ...(values.password?.trim()
            ? { password: values.password.trim() }
            : {}),
        });
        if (submitIntent === "draft") {
          // Save progress on a step before the last: the record is saved and
          // the form carries on to the next step instead of closing.
          toast.success("Progress saved");
          onSaved();
          goToStep(1);
          return;
        }
        toast.success("Staff member updated");
      } else {
        const created = await usersService.createUser({
          ...basePayload,
          password: (values.password ?? "").trim(),
        });
        toast.success("Staff member created");
        // The member now exists; the chosen documents go up before the form
        // closes, each showing its progress on its row. A failed file never
        // undoes the member — it is named, to be added again from the profile.
        const queue = buildUploadQueue(stagedDocuments);
        const createdId = (created as { id?: string } | null)?.id;
        if (queue.length > 0 && createdId) {
          setUploadingStaged(true);
          try {
            const results = await uploadStagedDocuments(
              queue,
              adminStaffDocumentsApi(createdId).upload,
              (id, patch) =>
                setStagedDocuments((current) =>
                  updateStagedDocument(current, id, patch),
                ),
            );
            const summary = summariseStagedUploads(results);
            if (summary?.tone === "success") toast.success(summary.message);
            else if (summary) {
              toast.error(summary.message, {
                description: summary.description,
                duration: 15_000,
              });
            }
          } finally {
            setUploadingStaged(false);
          }
        } else if (queue.length > 0) {
          toast.error(
            "The staff member was saved, but the documents were not uploaded. Upload them from the staff member's profile.",
          );
        }
        setStagedDocuments([]);
      }
      onSaved();
      onOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save staff member";
      applyApiValidationError(message);
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  /**
   * Refuses to move past a step that still misses something required, with
   * the error on the field and the step left open. For a new member nothing
   * is saved until the end, so without this a missing registration surfaced
   * only at the final Submit.
   */
  const blockIfStepsIncomplete = (stepIds: StaffWizardStepId[]): boolean => {
    // Missing required fields, and anything typed in a form the server
    // would refuse (a year of "12.5"), both keep the member on the step.
    const blockers = Object.entries({
      ...getStepFormatErrors(form.getValues(), stepIds),
      ...getStepBlockers(form.getValues(), isDoctor, stepIds),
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
    const nextIndex = activeIndex + direction;
    if (nextIndex >= 0 && nextIndex < visibleSteps.length) {
      if (direction === 1 && blockIfStepsIncomplete([activeStep])) return;
      setActiveStep(visibleSteps[nextIndex].id);
    }
  };

  /** A tab further on is reached only once the steps before it are done. */
  const openStep = (stepId: StaffWizardStepId) => {
    const targetIndex = visibleSteps.findIndex((step) => step.id === stepId);
    if (
      !isEditing &&
      targetIndex > activeIndex &&
      blockIfStepsIncomplete(
        visibleSteps.slice(activeIndex, targetIndex).map((step) => step.id),
      )
    ) {
      return;
    }
    setActiveStep(stepId);
  };

  const isLastStep = activeIndex === visibleSteps.length - 1;

  return (
    <Dialog open={open} onOpenChange={requestOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={`flex ${MODAL_WIDE_SIZE_CLASS} h-[90dvh] flex-col gap-0 overflow-hidden p-0`}
      >
        <header
          className={cn(
            "m-4 mb-0 flex shrink-0 items-center gap-4",
            MODAL_HEADER_BAND_CLASS,
          )}
        >
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-white/85">
              Staff onboarding
            </p>
            <DialogTitle className="mt-0.5">
              {isEditing ? "Edit staff member" : "Register a staff member"}
            </DialogTitle>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-[11px] uppercase tracking-[0.14em] text-white/85">
                Status
              </p>
              <p className="text-xs">
                {isEditing ? "Saved" : "Draft — not submitted"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => requestOpenChange(false)}
              aria-label="Close"
              className={MODAL_HEADER_CLOSE_CLASS}
            >
              <X className="size-4" />
            </button>
          </div>
        </header>

        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <MaybeDocumentsProvider
            api={documentsApi}
            readOnly={!canSave}
            staged={stagedValue}
          >
            <form
              onSubmit={handleSubmit(onSubmit, onInvalid)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-hidden px-6 py-5 lg:grid-cols-[minmax(0,1fr)_340px]">
                <div className="flex min-h-0 flex-col">
                  <nav className="mb-4 flex shrink-0 flex-wrap gap-1.5">
                    {visibleSteps.map((step, index) => {
                      const isActive = step.id === activeStep;
                      return (
                        <button
                          key={step.id}
                          type="button"
                          aria-selected={isActive}
                          role="tab"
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

                  <ScrollArea className="min-h-0 flex-1 rounded-[11px] border border-border bg-card">
                    <div className="px-6 py-5">
                      <h2 className="text-base font-semibold">
                        {stepHeading(currentStep, isDoctor).title}
                      </h2>
                      <p className="mt-1 mb-4 text-[12.5px] leading-[1.5] text-muted-foreground">
                        {stepHeading(currentStep, isDoctor).description}
                      </p>

                      {activeStep === "identity" ? (
                        <StaffIdentityStep
                          form={form}
                          isEditing={isEditing}
                          // The same Identity step as the invite link: the
                          // member sets their own password, and the email is
                          // their login ID.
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
                          managers={managers}
                          isDoctor={isDoctor}
                          roleLockReason={roleLockReason}
                          currentRole={loadedMember?.role ?? null}
                        />
                      ) : null}
                      {activeStep === "credentials" ? (
                        <StaffCredentialsStep
                          form={form}
                          isEditing={isEditing}
                          staffCategory={onboarding.staffCategory}
                        />
                      ) : null}
                      {activeStep === "booking" ? (
                        <StaffBookingStep
                          form={form}
                          staffId={staffId}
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
                    </div>
                  </ScrollArea>
                </div>

                <aside className="hidden min-h-0 lg:block">
                  <ScrollArea className="h-full">
                    <StaffWizardPreview
                      values={onboarding}
                      fullName={fullName}
                      branchName={branchName}
                      consultationFee={consultationFee}
                    />
                  </ScrollArea>
                </aside>
              </div>

              <footer className="flex shrink-0 items-center gap-2.5 border-t border-border px-6 py-3.5">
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
                  canSave ? (
                    <Button
                      type="submit"
                      disabled={saving}
                      onClick={() => setSubmitIntent("submitted")}
                    >
                      {saving && submitIntent === "submitted" ? (
                        <Loader2 className="mr-2 size-4 animate-spin" />
                      ) : (
                        <Check className="mr-2 size-4" />
                      )}
                      Submit
                    </Button>
                  ) : null
                ) : isEditing && !canSave ? (
                  // Only viewing: nothing is saved, so an incomplete step
                  // does not hold them back.
                  <Button
                    type="button"
                    onClick={() =>
                      setActiveStep(visibleSteps[activeIndex + 1].id)
                    }
                  >
                    Next
                  </Button>
                ) : isEditing ? (
                  <Button
                    type="submit"
                    disabled={saving}
                    onClick={() => setSubmitIntent("draft")}
                  >
                    {saving && submitIntent === "draft" ? (
                      <Loader2 className="mr-2 size-4 animate-spin" />
                    ) : null}
                    Save progress
                  </Button>
                ) : (
                  // A new member cannot be saved part-way (the server needs
                  // the role, posting and credentials together), so until the
                  // final Submit their entries are kept in the form.
                  <Button type="button" onClick={() => goToStep(1)}>
                    Save progress
                  </Button>
                )}
              </footer>
            </form>
          </MaybeDocumentsProvider>
        )}
      </DialogContent>
    </Dialog>
  );
}
