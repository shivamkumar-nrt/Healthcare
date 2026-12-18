"use client";

import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useEffect, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { CalendarDays, Check, RotateCcw, Sparkles } from "lucide-react";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { getTodayIsoDate } from "@/lib/iso-date";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useCanManagePatients } from "@/components/tenant/features/patients/patient-form-modal-context";
import {
  intakeScanFieldsToCheck,
  scannedIntakeValues,
  scannedRegistrationValues,
  type PatientIntakeScan,
} from "@/components/tenant/features/patients/patient-intake-scan.helpers";
import {
  EMPTY_PATIENT_PHOTO,
  PatientPhotoField,
  type PatientPhotoValue,
} from "@/components/tenant/features/patients/components/PatientPhotoField";
import {
  PATIENT_DOCUMENT_TITLES,
  PatientDocumentsField,
} from "@/components/tenant/features/patients/components/PatientDocumentsField";
import { PatientRecordDocuments } from "./components/PatientRecordDocuments";
import { uploadPatientDocument } from "@/services/patient-documents.service";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  EMPTY_FAMILY_DECISION,
  FamilyOnNumberPanel,
  familyDecisionError,
  useFamilyOnNumber,
  type FamilyDecision,
} from "@/components/tenant/features/patients/family-on-number";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isIndianMobileNumber,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import {
  createPatient,
  getPatientById,
  updatePatientAvatar,
  updatePatient,
  type PatientDetail,
  type PatientFormInput,
} from "@/services/patients.service";
import {
  EMPTY_INTAKE_VALUES,
  toIntakeValues,
  toPatientIntakePayload,
  type PatientIntakeValues,
} from "@/components/tenant/features/patients/patient-intake.helpers";
import {
  PatientIntakeConcernFields,
  PatientIntakeConsentFields,
  PatientIntakeHistoryFields,
  PatientIntakeIdentityFields,
} from "@/components/tenant/features/patients/PatientIntakeFields";

const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const RELATIONSHIPS = [
  "Spouse",
  "Father",
  "Mother",
  "Son",
  "Daughter",
  "Sibling",
  "Friend",
  "Other",
];

function toDateFromIso(value?: string): Date | undefined {
  if (!value) {
    return undefined;
  }

  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function toIsoDate(value: Date): string {
  const year = value.getFullYear();
  const month = `${value.getMonth() + 1}`.padStart(2, "0");
  const day = `${value.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Whole years from an ISO date of birth to today; null when not a date. */
export function ageFromIsoDate(value?: string, today = new Date()): number | null {
  const birth = toDateFromIso(value);
  if (!birth) return null;
  let age = today.getFullYear() - birth.getFullYear();
  const beforeBirthday =
    today.getMonth() < birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() < birth.getDate());
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

function formatClinicDate(value?: string): string {
  const date = value ? new Date(value) : new Date();
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      });
}

function formatPatientDateLabel(value?: string): string {
  const date = toDateFromIso(value);
  if (!date) {
    return "Select date of birth";
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

const patientFormSchema = z.object({
  name: z.string().trim().min(1, "Full name is required"),
  email: z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || z.string().email().safeParse(value).success,
      "Enter a valid email address",
    ),
  phone: z.string().trim().min(1, "Phone number is required"),
  gender: z.string().trim().min(1, "Gender is required"),
  dateOfBirth: z
    .string()
    .trim()
    .min(1, "Date of birth is required")
    .refine((value) => value <= getTodayIsoDate(), {
      message: "Date of birth cannot be in the future",
    }),
  bloodGroup: z.string().trim().optional(),
  address: z.string().trim().optional(),
  city: z.string().trim().optional(),
  state: z.string().trim().optional(),
  pincode: z.string().trim().optional(),
  emergencyContact: z.string().trim().optional(),
  emergencyPhone: z.string().trim().optional(),
  relationship: z.string().trim().optional(),
});

type PatientFormValues = z.infer<typeof patientFormSchema>;

const emptyForm: PatientFormValues = {
  name: "",
  email: "",
  phone: "",
  gender: "",
  dateOfBirth: "",
  bloodGroup: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  emergencyContact: "",
  emergencyPhone: "",
  relationship: "",
};

function toFormValues(
  patient: PatientDetail,
  currency: string,
): PatientFormValues {
  return {
    name: patient.name,
    email: patient.email,
    phone: formatPhoneForInput(patient.phone, currency),
    gender: patient.gender,
    dateOfBirth: patient.dateOfBirth,
    bloodGroup: patient.bloodGroup,
    address: patient.address,
    city: patient.city,
    state: patient.state,
    pincode: patient.pincode,
    emergencyContact: patient.emergencyContact,
    emergencyPhone: formatPhoneForInput(patient.emergencyPhone, currency),
    relationship: patient.relationship,
  };
}

function toPayload(
  values: PatientFormValues,
  currency: string,
): PatientFormInput {
  return {
    fullName: values.name.trim(),
    email: values.email?.trim() || undefined,
    phone: normalizePhoneForApi(values.phone, currency),
    gender: values.gender.trim() || undefined,
    dateOfBirth: values.dateOfBirth || undefined,
    bloodGroup: values.bloodGroup?.trim() || undefined,
    address: values.address?.trim() || undefined,
    city: values.city?.trim() || undefined,
    state: values.state?.trim() || undefined,
    pincode: values.pincode?.trim() || undefined,
    emergencyContact: values.emergencyContact?.trim() || undefined,
    emergencyPhone: values.emergencyPhone?.trim()
      ? normalizePhoneForApi(values.emergencyPhone, currency)
      : undefined,
    relationship: values.relationship?.trim() || undefined,
  };
}

function mapServerError(
  message: string,
  setError: ReturnType<typeof useForm<PatientFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();

  if (
    lowered.includes("emergencyphone") ||
    lowered.includes("emergency phone")
  ) {
    setError("emergencyPhone", { type: "server", message });
    return true;
  }
  if (
    lowered.includes("emergencycontact") ||
    lowered.includes("emergency contact")
  ) {
    setError("emergencyContact", { type: "server", message });
    return true;
  }
  if (lowered.includes("email")) {
    setError("email", { type: "server", message });
    return true;
  }
  if (lowered.includes("phone")) {
    setError("phone", { type: "server", message });
    return true;
  }
  if (lowered.includes("name")) {
    setError("name", { type: "server", message });
    return true;
  }

  setError("name", { type: "server", message });
  return false;
}

export interface CreatePatientPageProps {
  /**
   * "modal" drops the page header and the page's own card, so the same form can
   * be shown over whatever screen the user is already on. The dialog supplies
   * the frame and the footer; everything between them is identical.
   */
  variant?: "page" | "modal";
  /**
   * Which patient is being edited, when there is no URL to read it from.
   *
   * The routed page takes this from `useParams`. A modal has no route of its
   * own, and reading the URL there would be actively wrong: opened over
   * `/patients/all-patients/002664`, an "Add Patient" dialog would find that id
   * in the params and quietly turn into an edit form for whoever is on screen.
   * So a modal is told, and never guesses.
   */
  patientId?: string;
  /** Saved successfully — the caller closes itself and refreshes its list. */
  onSaved?: (patientId?: string) => void;
  /** Dismissed without saving. */
  onCancel?: () => void;
  /**
   * A paper intake form the AI has read. Its answers pre-fill a new patient's
   * form and the scan is attached to Documents on save — nothing is created
   * until reception has checked the fields and pressed Save.
   */
  intakeScan?: PatientIntakeScan;
}

export function CreatePatientPage({
  variant = "page",
  patientId,
  onSaved,
  onCancel,
  intakeScan,
}: CreatePatientPageProps = {}) {
  const isModal = variant === "modal";
  const phoneCurrency = useTenantPhoneCurrency();
  const params = useParams<{ id?: string }>();
  const routeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  // A modal is told which patient it is for; only the routed page reads the URL.
  const id = isModal ? patientId : routeId;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const [loading, setLoading] = useState(Boolean(id));
  const [dobPickerOpen, setDobPickerOpen] = useState(false);
  /**
   * The intake form's answers. Held outside react-hook-form because none of
   * them is required or cross-validated, and the same state shape is what the
   * reception wizard's quick dialog passes to the very same field components.
   */
  const formatScannedPhone = (value: string) =>
    formatPhoneForInput(value, phoneCurrency);
  const [intake, setIntake] = useState<PatientIntakeValues>(() =>
    intakeScan && !patientId
      ? scannedIntakeValues(intakeScan.values, formatScannedPhone)
      : EMPTY_INTAKE_VALUES,
  );
  const patchIntake = (patch: Partial<PatientIntakeValues>) =>
    setIntake((current) => ({ ...current, ...patch }));

  const isEdit = Boolean(id);
  // Reached by a direct /edit or /create link without the permission: the
  // form is shown read-only, with no Save/Update that would only be refused.
  const { canManage, loading: permissionsLoading } = useCanManagePatients();
  const readOnly = !permissionsLoading && !canManage;
  // Attaching documents is its own permission (patient documents).
  const { permissionSlugs, user } = useAuth();
  // "Completed with the patient by" on the intake: whoever is signed in.
  const staffName = [user?.profile?.firstName, user?.profile?.lastName]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" ");
  // The paper form's clinic boxes, filled from the record on an edit.
  const [registration, setRegistration] = useState<{
    patientNumber: string;
    registeredDate: string;
    intakeCapturedAt: string;
  } | null>(null);
  const canUploadDocuments = hasPermissionSlug(
    permissionSlugs,
    "tenant:patient.registration:documents",
  );
  const [photo, setPhoto] = useState<PatientPhotoValue>(EMPTY_PATIENT_PHOTO);
  const [documents, setDocuments] = useState<File[]>(() =>
    intakeScan && !patientId ? [intakeScan.file] : [],
  );
  // What each file is, keyed by the file itself so removing one never shifts
  // the names of the rest. The AI-read intake scan is named for what it is.
  const [documentTitles, setDocumentTitles] = useState<Map<File, string>>(
    () =>
      new Map(
        intakeScan && !patientId
          ? [[intakeScan.file, PATIENT_DOCUMENT_TITLES[0]]]
          : [],
      ),
  );
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues:
      intakeScan && !patientId
        ? {
            ...emptyForm,
            ...scannedRegistrationValues(intakeScan.values, formatScannedPhone),
          }
        : emptyForm,
  });
  const scanFieldsToCheck =
    intakeScan && !isEdit ? intakeScanFieldsToCheck(intakeScan.values) : [];

  // A new patient's number may already carry a family at this clinic.
  const [familyDecision, setFamilyDecision] = useState<FamilyDecision>(
    EMPTY_FAMILY_DECISION,
  );
  const watchedPhone = useWatch({ control, name: "phone" });
  const watchedName = useWatch({ control, name: "name" });
  const watchedDateOfBirth = useWatch({ control, name: "dateOfBirth" });
  const watchedAge = ageFromIsoDate(watchedDateOfBirth);
  const phoneForApi =
    !isEdit && watchedPhone && isPhoneValidForCurrency(watchedPhone, phoneCurrency)
      ? normalizePhoneForApi(watchedPhone, phoneCurrency)
      : null;
  const { members: familyOnNumber } = useFamilyOnNumber(phoneForApi);

  useEffect(() => {
    if (!id) {
      return;
    }

    const loadPatient = async () => {
      try {
        setLoading(true);
        const patient = await getPatientById(id);
        reset(toFormValues(patient, phoneCurrency));
        setIntake(toIntakeValues(patient));
        setRegistration({
          patientNumber: patient.patientNumber,
          registeredDate: patient.registeredDate,
          intakeCapturedAt: patient.intakeCapturedAt,
        });
        setPhoto({
          preview: patient.avatarUrl ?? null,
          dataUrl: null,
          removed: false,
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load patient",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadPatient();
  }, [id, phoneCurrency, reset]);

  const handleReset = () => {
    reset(emptyForm);
    setIntake(EMPTY_INTAKE_VALUES);
    setPhoto(EMPTY_PATIENT_PHOTO);
    setDocuments([]);
    setDocumentTitles(new Map());
  };

  /**
   * The photo and documents go up once the patient record exists. A failure
   * here does not undo the saved registration; it is named so it can be
   * retried from the patient's record.
   */
  const saveAttachments = async (patientId: string) => {
    const problems: string[] = [];
    if (photo.dataUrl || (photo.removed && isEdit)) {
      try {
        await updatePatientAvatar(patientId, photo.dataUrl ?? "");
      } catch (error) {
        problems.push(
          `photo (${error instanceof Error ? error.message : "not saved"})`,
        );
      }
    }
    if (canUploadDocuments) {
      for (const file of documents) {
        try {
          await uploadPatientDocument(patientId, file, {
            title: documentTitles.get(file) || undefined,
          });
        } catch (error) {
          problems.push(
            `${file.name} (${error instanceof Error ? error.message : "not uploaded"})`,
          );
        }
      }
    }
    if (problems.length > 0) {
      toast.warning(
        `Patient saved, but not: ${problems.join(", ")}. Try again from the patient's record.`,
        { duration: 12000 },
      );
    } else if (documents.length > 0 && canUploadDocuments) {
      toast.success(
        `${documents.length} document${documents.length === 1 ? "" : "s"} uploaded`,
      );
    }
  };

  const onSubmit = async (values: PatientFormValues) => {
    if (readOnly) {
      toast.error("You do not have permission to add or edit patients.");
      return;
    }
    // Only what this save changes: an older record may hold a value that fails
    // these checks, and an unrelated edit must still go through.
    if (
      !isPhoneValidForCurrency(values.phone, phoneCurrency) ||
      (dirtyFields.phone && !isIndianMobileNumber(values.phone))
    ) {
      setError("phone", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      return;
    }

    if (
      dirtyFields.pincode &&
      values.pincode?.trim() &&
      !/^\d{6}$/.test(values.pincode.trim())
    ) {
      setError("pincode", {
        type: "manual",
        message: "Pincode must be 6 digits",
      });
      return;
    }

    if (
      values.emergencyPhone?.trim() &&
      !isPhoneValidForCurrency(values.emergencyPhone, phoneCurrency)
    ) {
      setError("emergencyPhone", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      return;
    }

    if (
      intake.alternatePhone.trim() &&
      !isPhoneValidForCurrency(intake.alternatePhone, phoneCurrency)
    ) {
      toast.error("Enter a valid alternate phone number");
      return;
    }

    const familyProblem = isEdit
      ? null
      : familyDecisionError(familyOnNumber, familyDecision);
    if (familyProblem) {
      setError("phone", { type: "manual", message: familyProblem });
      return;
    }

    const payload: PatientFormInput = {
      ...toPayload(values, phoneCurrency),
      ...toPatientIntakePayload(intake, {
        normalizePhone: (value) => normalizePhoneForApi(value, phoneCurrency),
      }),
      ...(!isEdit && familyOnNumber.length > 0
        ? {
            registerAsFamilyMember: true,
            familyRelation: familyDecision.familyRelation,
          }
        : {}),
    };

    try {
      if (isEdit && id) {
        await updatePatient(id, payload);
        toast.success("Patient updated successfully");
        await saveAttachments(id);
        onSaved?.(id);
      } else {
        const created = await createPatient(payload);
        toast.success("Patient created successfully");
        if (created?.id) {
          await saveAttachments(created.id);
        }
        onSaved?.(created?.id);
      }
      // Only the routed page navigates. A modal hands the outcome back and
      // leaves the user on the screen they were already working on.
      if (!isModal) {
        navigateTo("/patients/all-patients");
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save patient";
      mapServerError(message, setError);
      toast.error(message);
    }
  };

  if (loading) {
    return (
      // `h-screen` inside a dialog is a screen's worth of blank inside a box
      // that is already shorter than the screen, so the spinner scrolls off its
      // own frame. In a modal it fills whatever it was given instead.
      <div
        className={`flex items-center justify-center ${
          isModal ? "h-full min-h-[240px]" : "h-screen"
        }`}
      >
        <div className="text-sm text-gray-600 dark:text-zinc-400">
          Loading patient...
        </div>
      </div>
    );
  }

  return (
    <>
      {/* The page's own chrome. A modal is framed by the dialog instead — same
          title, same two actions, moved to a footer where a dialog's actions
          belong — so neither surface has a header the other has to work
          around. */}
      {isModal ? null : (
        <PageHeader
          title={isEdit ? "Edit Patient" : "Add Patient"}
          breadcrumbs={[
            { label: "Patients", onClick: () => undefined },
            {
              label: "All Patients",
              onClick: () => navigateTo("/patients/all-patients"),
            },
            { label: isEdit ? "Edit" : "Add New" },
          ]}
          actions={
            readOnly
              ? []
              : [
                  {
                    label: "Reset",
                    icon: RotateCcw,
                    onClick: handleReset,
                    variant: "outline",
                    disabled: isSubmitting,
                  },
                  {
                    label: isEdit ? "Update Patient" : "Save Patient",
                    icon: Check,
                    onClick: handleSubmit(onSubmit),
                    variant: "primary",
                    disabled: isSubmitting,
                  },
                ]
          }
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
      )}

      {/* In a dialog the frame is the card, so the form drops the page's
          padding and its own border — two nested rounded boxes with a gutter
          between them is the tell of a page dropped into a modal. */}
      <div className={isModal ? "" : "px-4 py-4"}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className={
            isModal
              ? ""
              : "border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black"
          }
        >
          {intakeScan && !isEdit ? (
            <div
              role="status"
              className="mx-4 md:mx-6 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <p className="flex items-center gap-2 font-medium">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                Filled from the intake form by AI — check every field against
                the paper before saving.
              </p>
              {scanFieldsToCheck.length > 0 ? (
                <p className="mt-1 text-xs">
                  Could not read or left empty: {scanFieldsToCheck.join(", ")}.
                </p>
              ) : null}
              {!intakeScan.values.dateOfBirth && intakeScan.values.age ? (
                <p className="mt-1 text-xs">
                  Age written on the form: {intakeScan.values.age}. Enter the
                  date of birth.
                </p>
              ) : null}
              {canUploadDocuments ? (
                <p className="mt-1 text-xs">
                  The scanned form ({intakeScan.file.name}) will be saved to
                  the patient&apos;s documents.
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Personal Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Basic details of the patient including name, contact, gender,
                and blood group.
              </p>
            </div>
            <div className="space-y-4">
              {/* The paper form's shaded "filled by the clinic" boxes. The
                  registration no. is the patient's UHID, given on save. */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Registration No.
                  </Label>
                  <div
                    className={`flex h-9 items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm dark:border-zinc-800 dark:bg-zinc-900 ${
                      registration?.patientNumber
                        ? "text-gray-900 dark:text-white"
                        : "text-gray-400 dark:text-zinc-500"
                    }`}
                  >
                    {registration?.patientNumber || "Assigned when you save"}
                  </div>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Date
                  </Label>
                  <div className="flex h-9 items-center rounded-md border border-gray-200 bg-gray-50 px-3 text-sm text-gray-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-white">
                    {formatClinicDate(registration?.registeredDate)}
                  </div>
                </div>
              </div>
              <PatientPhotoField
                value={photo}
                onChange={setPhoto}
                disabled={readOnly || isSubmitting}
              />
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Full Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    placeholder="e.g. Rajesh Sharma"
                    {...register("name")}
                  />
                  {errors.name?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.name.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Email Address
                  </Label>
                  <Input
                    type="email"
                    placeholder="rajesh.sharma@email.com"
                    {...register("email")}
                  />
                  {errors.email?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.email.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Phone Number <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="phone"
                    render={({ field }) => (
                      <Input
                        type="tel"
                        placeholder={
                          phoneCurrency === "INR"
                            ? "+91 98765 43210"
                            : "+1 (555) 123-4567"
                        }
                        value={field.value ?? ""}
                        onChange={(event) =>
                          field.onChange(
                            formatPhoneForInput(
                              event.target.value,
                              phoneCurrency,
                            ),
                          )
                        }
                      />
                    )}
                  />
                  {errors.phone?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.phone.message}
                    </p>
                  ) : null}
                  {!isEdit ? (
                    <FamilyOnNumberPanel
                      className="mt-2"
                      members={familyOnNumber}
                      newMemberName={watchedName ?? ""}
                      decision={familyDecision}
                      onDecisionChange={setFamilyDecision}
                      useExistingLabel="Open"
                      onUseExisting={(member) => {
                        if (isModal) {
                          onSaved?.(member.id);
                          return;
                        }
                        // Over the form, so closing it leaves the entry as it was.
                        openPatientDetail(member.id, member.fullName);
                      }}
                    />
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Gender <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="gender"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select gender" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Select gender</SelectItem>
                          <SelectItem value="Male">Male</SelectItem>
                          <SelectItem value="Female">Female</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.gender?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.gender.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Date of Birth <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="dateOfBirth"
                    render={({ field }) => (
                      <Popover open={dobPickerOpen} onOpenChange={setDobPickerOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            className="w-full justify-between border-gray-200 bg-white px-3 text-left text-sm font-normal text-gray-900 hover:bg-gray-50 dark:border-zinc-800 dark:bg-black dark:text-white dark:hover:bg-zinc-900"
                          >
                            <span>
                              {formatPatientDateLabel(field.value || "")}
                            </span>
                            <CalendarDays className="h-4 w-4 text-gray-500 dark:text-zinc-400" />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-auto p-0">
                          <Calendar
                            mode="single"
                            captionLayout="dropdown"
                            selected={toDateFromIso(field.value || "")}
                            onSelect={(nextDate) => {
                              if (nextDate) {
                                field.onChange(toIsoDate(nextDate));
                                setDobPickerOpen(false);
                              }
                            }}
                            disabled={{ after: new Date() }}
                            fromYear={1900}
                            toYear={new Date().getFullYear()}
                            initialFocus
                          />
                        </PopoverContent>
                      </Popover>
                    )}
                  />
                  {errors.dateOfBirth?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.dateOfBirth.message}
                    </p>
                  ) : watchedAge !== null ? (
                    // The paper form's "Age" box, worked out from the date.
                    <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                      Age: {watchedAge} {watchedAge === 1 ? "year" : "years"}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Blood Group
                  </Label>
                  <Controller
                    control={control}
                    name="bloodGroup"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select blood group" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">
                            Select blood group
                          </SelectItem>
                          {BLOOD_GROUPS.map((group) => (
                            <SelectItem key={group} value={group}>
                              {group}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>

              {/* Intake form section 1 — the identity questions the paper form
                  asks that registration did not. */}
              <PatientIntakeIdentityFields
                values={intake}
                onChange={patchIntake}
                phoneInput={({ value, onChange }) => (
                  <Input
                    type="tel"
                    placeholder={
                      phoneCurrency === "INR"
                        ? "+91 98765 43211"
                        : "+1 (555) 123-4567"
                    }
                    value={value}
                    onChange={(event) =>
                      onChange(
                        formatPhoneForInput(event.target.value, phoneCurrency),
                      )
                    }
                  />
                )}
              />
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Address
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Patient&apos;s residential address details.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Street Address
                </Label>
                <Input
                  placeholder="e.g. 42, MG Road, Indiranagar"
                  {...register("address")}
                />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    City
                  </Label>
                  <Input placeholder="e.g. Bangalore" {...register("city")} />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    State
                  </Label>
                  <Input placeholder="e.g. Karnataka" {...register("state")} />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Pincode
                  </Label>
                  <Input
                    placeholder="e.g. 560001"
                    inputMode="numeric"
                    maxLength={6}
                    {...register("pincode")}
                  />
                  {errors.pincode?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.pincode.message}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Emergency Contact
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Emergency contact details for the patient.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Contact Name
                  </Label>
                  <Input
                    placeholder="e.g. Sunita Sharma"
                    {...register("emergencyContact")}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Phone Number
                  </Label>
                  <Controller
                    control={control}
                    name="emergencyPhone"
                    render={({ field }) => (
                      <Input
                        type="tel"
                        placeholder={
                          phoneCurrency === "INR"
                            ? "+91 98765 43210"
                            : "+1 (555) 123-4567"
                        }
                        value={field.value ?? ""}
                        onChange={(event) =>
                          field.onChange(
                            formatPhoneForInput(
                              event.target.value,
                              phoneCurrency,
                            ),
                          )
                        }
                      />
                    )}
                  />
                  {errors.emergencyPhone?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.emergencyPhone.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Relationship
                </Label>
                <Controller
                  control={control}
                  name="relationship"
                  render={({ field }) => (
                    <Select
                      value={field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select relationship" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">
                          Select relationship
                        </SelectItem>
                        {RELATIONSHIPS.map((relationship) => (
                          <SelectItem key={relationship} value={relationship}>
                            {relationship}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Reason for Visit
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Section 2 of the intake form — what the patient came in for, in
                their own words.
              </p>
            </div>
            <PatientIntakeConcernFields values={intake} onChange={patchIntake} />
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Medical &amp; Skin / Hair History
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Section 3 — conditions, allergies, current medicines and past
                procedures. These feed the consultation screen and the safety
                flags on the patient journey.
              </p>
            </div>
            <PatientIntakeHistoryFields values={intake} onChange={patchIntake} />
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Consents &amp; Declaration
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Sections 4 and 5 — clinical photography and AI assistance. Tick
                only what the patient agreed to; anything left unticked is
                recorded as declined.
              </p>
            </div>
            <PatientIntakeConsentFields
              values={intake}
              onChange={patchIntake}
              patientName={watchedName}
              staffName={staffName}
              declaredOn={registration?.intakeCapturedAt || undefined}
              patientAge={watchedAge}
            />
          </div>

          {canUploadDocuments && !readOnly ? (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Upload Documents
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    The intake form, signed consent form or any other papers.
                    Pick what each one is; they are added to the patient&apos;s
                    Documents when you save.
                  </p>
                </div>
                <div className="space-y-3">
                  {/* On an edit, what is already on the record — otherwise the
                      empty upload box reads as if the documents were lost. */}
                  {isEdit && id ? (
                    <div className="rounded-lg border border-gray-200 px-3 py-2 dark:border-zinc-800">
                      <p className="mb-1 text-xs font-semibold text-gray-700 dark:text-zinc-300">
                        Already uploaded
                      </p>
                      <PatientRecordDocuments patientId={id} />
                    </div>
                  ) : null}
                  <PatientDocumentsField
                    files={documents}
                    onChange={setDocuments}
                    disabled={isSubmitting}
                    titleOf={(file) => documentTitles.get(file) ?? ""}
                    onTitleChange={(file, title) =>
                      setDocumentTitles((current) => new Map(current).set(file, title))
                    }
                  />
                </div>
              </div>
            </>
          ) : null}
          <button type="submit" className="hidden" aria-hidden="true" />

          {/* The dialog's actions. Inside the `form` rather than beside it, so
              Save is a real submit button — a submit outside its form does
              nothing, and the keyboard path (Enter in a field) has to reach the
              same handler the button does. */}
          {isModal ? (
            <div className="sticky bottom-0 flex items-center justify-end gap-2 border-t border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black md:px-6">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                disabled={isSubmitting}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </Button>
              {onCancel ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onCancel}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
              ) : null}
              {readOnly ? null : (
                <Button type="submit" size="sm" disabled={isSubmitting}>
                  <Check className="h-3.5 w-3.5" />
                  {isSubmitting
                    ? "Saving..."
                    : isEdit
                      ? "Update Patient"
                      : "Save Patient"}
                </Button>
              )}
            </div>
          ) : null}
        </form>
      </div>
    </>
  );
}
