"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import {
  User,
  Mail,
  Phone,
  MapPin,
  CalendarDays,
  Heart,
  Shield,
  AlertCircle,
  Pill,
  Edit3,
  Save,
  X,
  Droplets,
  UserCheck,
  FileHeart,
  Building2,
  Camera,
  Trash2,
  Briefcase,
  ClipboardList,
  Download,
  FileCheck2,
  FileText,
  FolderOpen,
  Loader2,
  Stethoscope,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  isPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import {
  deletePatientPortalDocument,
  updatePatientPortalProfile,
  type PatientPortalRecord,
} from "@/services/patient-portal.service";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { PortalDocumentUpload } from "@/components/tenant/features/patient-portal/PortalDocumentUpload";
import {
  formatPortalAge,
  portalDetailSections,
  portalDocuments,
} from "@/components/tenant/features/patient-portal/patient-profile-details.helpers";
import {
  buildPortalHealthSummary,
  pickPortalClinicRecord,
} from "@/components/tenant/features/patient-portal/portal-clinic-cards.helpers";
import { formatRecordDate } from "@/components/tenant/features/patients/patient-record-details.helpers";
import {
  normalizePatientBloodGroup,
  normalizePatientGender,
  PATIENT_BLOOD_GROUP_OPTIONS,
  PATIENT_GENDER_OPTIONS,
  PATIENT_PROFILE_MAX_LENGTHS,
  patientProfileSchema,
  resolvePatientProfileServerErrorField,
  type PatientProfileFormValues,
} from "@/components/tenant/features/patient-portal/patient-profile.validation";
import { motion } from "motion/react";
import {
  PORTAL_CONTAINER_CLASS,
  PortalBandChip,
  PortalPageBand,
} from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";

const FIELD_MAX_LENGTHS: Partial<Record<keyof PatientProfileFormValues, number>> =
  {
    fullName: PATIENT_PROFILE_MAX_LENGTHS.fullName,
    gender: PATIENT_PROFILE_MAX_LENGTHS.gender,
    bloodGroup: PATIENT_PROFILE_MAX_LENGTHS.bloodGroup,
    address: PATIENT_PROFILE_MAX_LENGTHS.address,
    city: PATIENT_PROFILE_MAX_LENGTHS.city,
    state: PATIENT_PROFILE_MAX_LENGTHS.state,
    pincode: PATIENT_PROFILE_MAX_LENGTHS.pincode,
    emergencyContact: PATIENT_PROFILE_MAX_LENGTHS.emergencyContact,
    relationship: PATIENT_PROFILE_MAX_LENGTHS.relationship,
    insuranceProvider: PATIENT_PROFILE_MAX_LENGTHS.insuranceProvider,
    policyNumber: PATIENT_PROFILE_MAX_LENGTHS.policyNumber,
    occupation: PATIENT_PROFILE_MAX_LENGTHS.occupation,
  };

/** Fields typed as a phone number: formatted as typed, dialled on mobile. */
const PHONE_FIELD_KEYS = new Set(["phone", "emergencyPhone", "alternatePhone"]);

const PATIENT_AVATAR_MAX_BYTES = 2 * 1024 * 1024;

/** Fields chosen from a list rather than typed. */
const SELECT_FIELD_OPTIONS: Partial<
  Record<keyof PatientProfileFormValues, readonly string[]>
> = {
  gender: PATIENT_GENDER_OPTIONS,
  bloodGroup: PATIENT_BLOOD_GROUP_OPTIONS,
};

function setPatientProfileServerError(
  message: string,
  setError: ReturnType<typeof useForm<PatientProfileFormValues>>["setError"],
) {
  const field = resolvePatientProfileServerErrorField(message);
  if (!field) {
    toast.error(message);
    return;
  }
  setError(field, {
    type: "server",
    message,
  });
}

const CLINIC_SECTION_ICONS: Record<string, typeof FileText> = {
  "Your Clinic": Stethoscope,
  Intake: ClipboardList,
  Consents: FileCheck2,
};

export function PatientProfilePage() {
  const { portalData, refresh, healthRecords } = usePatientPortalData();
  const { patient } = portalData;
  const searchParams = useSearchParams();
  const preferredTenantSlug = searchParams.get("tenantSlug");
  // The health summary Home's rail shows, from the same clinic record, so the
  // two screens agree on allergies and medicines (A207, A209).
  const healthSummary = useMemo(() => {
    const clinicRecord = pickPortalClinicRecord(
      healthRecords,
      portalData.clinics,
      preferredTenantSlug,
    );
    return buildPortalHealthSummary(
      portalData,
      clinicRecord?.journey.sidebar ?? null,
    );
  }, [healthRecords, portalData, preferredTenantSlug]);
  // What the clinic recorded at registration and on the intake form — shown,
  // not edited, exactly as the clinic's View Profile shows it.
  const clinicSections = useMemo(
    () =>
      portalDetailSections(patient, {
        clinics: portalData.clinics,
        appointments: portalData.appointments,
      }),
    [patient, portalData.clinics, portalData.appointments],
  );
  const documents = useMemo(
    () => portalDocuments(portalData.records),
    [portalData.records],
  );
  const [deletingDocumentId, setDeletingDocumentId] = useState<string | null>(
    null,
  );
  // Only documents the patient added themselves offer this (`canDelete`); the
  // server refuses anything else too.
  const handleDeleteDocument = async (document: PatientPortalRecord) => {
    if (!document.documentId || deletingDocumentId) return;
    if (
      !(await confirmAction({
        title: "Delete this document?",
        description: `"${document.title || "Untitled document"}" will be removed from your record. This cannot be undone.`,
        confirmLabel: "Delete",
      }))
    ) {
      return;
    }
    setDeletingDocumentId(document.documentId);
    try {
      await deletePatientPortalDocument(document.documentId);
      toast.success("Document deleted.");
      await refresh();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete the document",
      );
    } finally {
      setDeletingDocumentId(null);
    }
  };
  const phoneCurrency = useTenantPhoneCurrency();
  const [editing, setEditing] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<PatientProfileFormValues>({
    resolver: zodResolver(patientProfileSchema),
    defaultValues: {
      fullName: "",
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
      alternatePhone: "",
      occupation: "",
      relationship: "",
      insuranceProvider: "",
      policyNumber: "",
      insuranceExpiry: "",
      avatar: "",
    },
  });
  const avatarValue = useWatch({ control, name: "avatar" });
  // Age is not typed: it follows the date of birth, as on the clinic's form.
  const dateOfBirthValue = useWatch({ control, name: "dateOfBirth" });
  const phoneRegister = register("phone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
    },
  });
  const emergencyPhoneRegister = register("emergencyPhone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
    },
  });
  const alternatePhoneRegister = register("alternatePhone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
    },
  });

  useEffect(() => {
    reset({
      fullName: patient.name,
      email: patient.email,
      phone: formatPhoneForInput(patient.phone, phoneCurrency),
      gender: normalizePatientGender(patient.gender),
      dateOfBirth: patient.dateOfBirth,
      bloodGroup: normalizePatientBloodGroup(patient.bloodGroup),
      address: patient.address,
      city: patient.city,
      state: patient.state,
      pincode: patient.pincode,
      emergencyContact: patient.emergencyContact,
      emergencyPhone: formatPhoneForInput(patient.emergencyPhone, phoneCurrency),
      alternatePhone: formatPhoneForInput(patient.alternatePhone, phoneCurrency),
      occupation: patient.occupation,
      relationship: patient.relationship,
      insuranceProvider: patient.insuranceProvider,
      policyNumber: patient.policyNumber,
      insuranceExpiry: patient.insuranceExpiry,
      avatar: patient.avatarUrl,
    });
  }, [patient, phoneCurrency, reset]);

  const sections = useMemo(
    () => [
      {
        title: "Personal Information",
        icon: User,
        color: "text-[var(--brand-primary)]",
        bg: "bg-[var(--brand-primary)]/10",
        fields: [
          { label: "Full Name", value: patient.name, icon: User, key: "fullName" },
          { label: "Email", value: patient.email, icon: Mail, key: "email" },
          { label: "Phone", value: patient.phone, icon: Phone, key: "phone" },
          { label: "Gender", value: patient.gender, icon: UserCheck, key: "gender" },
          { label: "Date of Birth", value: patient.dateOfBirth, icon: CalendarDays, key: "dateOfBirth", type: "date" },
          { label: "Blood Group", value: patient.bloodGroup, icon: Droplets, key: "bloodGroup" },
          // Worked out from the date of birth - while editing, from the date
          // being typed - so it is shown, never typed (A206).
          {
            label: "Age",
            value: formatPortalAge(
              editing ? dateOfBirthValue : patient.dateOfBirth,
            ),
            icon: CalendarDays,
            key: "",
            readOnly: true,
          },
          { label: "Alternate No.", value: patient.alternatePhone, icon: Phone, key: "alternatePhone" },
          { label: "Occupation", value: patient.occupation, icon: Briefcase, key: "occupation" },
          // Recorded by the clinic; shown here, changed at the clinic.
          { label: "Family Relation", value: patient.familyRelation, icon: Heart, key: "", readOnly: true },
        ],
      },
      {
        title: "Address",
        icon: MapPin,
        color: "text-emerald-600",
        bg: "bg-emerald-50 dark:bg-emerald-900/20",
        fields: [
          { label: "Street", value: patient.address, icon: MapPin, key: "address" },
          { label: "City", value: patient.city, icon: Building2, key: "city" },
          { label: "State", value: patient.state, icon: Building2, key: "state" },
          { label: "PIN Code", value: patient.pincode, icon: MapPin, key: "pincode" },
        ],
      },
      {
        title: "Emergency Contact",
        icon: Shield,
        color: "text-red-600",
        bg: "bg-red-50 dark:bg-red-900/20",
        fields: [
          { label: "Name", value: patient.emergencyContact, icon: User, key: "emergencyContact" },
          { label: "Phone", value: patient.emergencyPhone, icon: Phone, key: "emergencyPhone" },
          { label: "Relationship", value: patient.relationship, icon: Heart, key: "relationship" },
          {
            label: "Guardian",
            value: [patient.guardianName, patient.guardianRelationship]
              .filter(Boolean)
              .join(" · "),
            icon: User,
            key: "",
            readOnly: true,
          },
        ],
      },
      {
        title: "Insurance",
        icon: FileHeart,
        color: "text-violet-600",
        bg: "bg-violet-50 dark:bg-violet-900/20",
        fields: [
          { label: "Provider", value: patient.insuranceProvider, icon: Building2, key: "insuranceProvider" },
          { label: "Policy No.", value: patient.policyNumber, icon: FileHeart, key: "policyNumber" },
          { label: "Expiry", value: patient.insuranceExpiry, icon: CalendarDays, key: "insuranceExpiry", type: "date" },
        ],
      },
    ],
    [patient, editing, dateOfBirthValue],
  );

  const onSubmit = async (values: PatientProfileFormValues) => {
    if (!isPhoneValidForCurrency(values.phone, phoneCurrency)) {
      setError("phone", { type: "manual", message: "Enter a valid phone number" });
      return;
    }

    if (!isOptionalPhoneValidForCurrency(values.emergencyPhone, phoneCurrency)) {
      setError("emergencyPhone", {
        type: "manual",
        message: "Enter a valid emergency phone number",
      });
      return;
    }

    if (!isOptionalPhoneValidForCurrency(values.alternatePhone, phoneCurrency)) {
      setError("alternatePhone", {
        type: "manual",
        message: "Enter a valid alternate phone number",
      });
      return;
    }

    try {
      await updatePatientPortalProfile({
        ...values,
        phone: normalizePhoneForApi(values.phone, phoneCurrency),
        emergencyPhone: normalizeOptionalPhoneForApi(
          values.emergencyPhone,
          phoneCurrency,
        ),
        // null clears a number the patient emptied; leaving it out kept it.
        alternatePhone:
          normalizeOptionalPhoneForApi(values.alternatePhone, phoneCurrency) ?? null,
      });
      await refresh();
      setEditing(false);
      toast.success("Profile updated successfully");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to update profile";
      setPatientProfileServerError(message, setError);
    }
  };

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) {
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("avatar", {
        type: "manual",
        message: "Only image files are allowed",
      });
      return;
    }
    if (file.size > PATIENT_AVATAR_MAX_BYTES) {
      setError("avatar", {
        type: "manual",
        message: "Profile image must be under 2 MB",
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setValue("avatar", String(reader.result ?? ""), {
        shouldDirty: true,
        shouldValidate: true,
      });
    };
    reader.onerror = () => {
      setError("avatar", {
        type: "manual",
        message: "Unable to read selected image",
      });
    };
    reader.readAsDataURL(file);
  };

  const summaryGroups = [
    {
      title: "Allergies",
      icon: AlertCircle,
      items: healthSummary.allergies,
      iconClass: "text-red-500",
      iconBg: "bg-red-50 dark:bg-red-900/20",
      chipClass:
        "border-red-100 bg-red-50 text-red-600 dark:border-red-800/30 dark:bg-red-900/20 dark:text-red-400",
    },
    {
      title: "Conditions",
      icon: Heart,
      items: healthSummary.conditions,
      iconClass: "text-amber-500",
      iconBg: "bg-amber-50 dark:bg-amber-900/20",
      chipClass:
        "border-amber-100 bg-amber-50 text-amber-700 dark:border-amber-800/30 dark:bg-amber-900/20 dark:text-amber-400",
    },
    {
      title: "Current medicines",
      icon: Pill,
      items: healthSummary.medications.map((medication) => medication.name),
      iconClass: "text-[var(--brand-primary)]",
      iconBg: "bg-[var(--brand-primary)]/10",
      chipClass:
        "border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]",
    },
  ];
  const bandChips = [
    [patient.gender, patient.age ? `${patient.age} yrs` : ""]
      .filter(Boolean)
      .join(" · "),
    patient.bloodGroup ? `Blood group ${patient.bloodGroup}` : "",
    patient.insuranceProvider ? `Insured · ${patient.insuranceProvider}` : "",
  ].filter(Boolean);

  const cancelEditing = () => {
    reset();
    setEditing(false);
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="min-h-full bg-[#f8f9fb] dark:bg-zinc-950"
    >
      <PortalPageBand
        eyebrow={
          patient.patientNumber
            ? `My profile · UHID ${patient.patientNumber}`
            : "My profile"
        }
        title={patient.name}
        leading={
          <div className="relative h-[76px] w-[76px]">
            <Avatar className="h-[76px] w-[76px] border-[3px] border-white/65">
              {avatarValue ? (
                <AvatarImage
                  src={avatarValue}
                  alt={patient.name}
                  className="object-cover"
                />
              ) : null}
              <AvatarFallback
                className="bg-[#e0a938] text-[1.625rem] text-[#1a4a5c]"
                style={{ fontWeight: 700 }}
              >
                {patient.avatar}
              </AvatarFallback>
            </Avatar>
            {editing ? (
              <>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(event) => {
                    handleAvatarFile(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  aria-label="Upload profile image"
                  title="Upload profile image"
                  className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-[#e0a938] text-[#1a4a5c] shadow-sm transition-transform hover:scale-105"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Camera className="h-4 w-4" />
                </button>
              </>
            ) : null}
          </div>
        }
        subtitle={
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            {patient.email ? (
              <span className="inline-flex min-w-0 items-center gap-1.5 break-all">
                <Mail className="h-3.5 w-3.5 shrink-0" /> {patient.email}
              </span>
            ) : null}
            {patient.phone ? (
              <span className="inline-flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 shrink-0" /> {patient.phone}
              </span>
            ) : null}
          </span>
        }
        actions={
          editing ? (
            <>
              <Button
                type="button"
                variant="outline"
                className="rounded-full border-white/40 bg-transparent text-white hover:bg-white/15 hover:text-white"
                onClick={cancelEditing}
              >
                <X className="mr-1.5 h-4 w-4" /> Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting}
                className="rounded-full bg-white text-[var(--brand-primary)] hover:bg-white/90"
              >
                <Save className="mr-1.5 h-4 w-4" /> Save
              </Button>
            </>
          ) : (
            <Button
              type="button"
              className="rounded-full bg-white text-[var(--brand-primary)] hover:bg-white/90"
              onClick={() => setEditing(true)}
            >
              <Edit3 className="mr-1.5 h-4 w-4" /> Edit profile
            </Button>
          )
        }
      >
        {bandChips.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-[7px]">
            {bandChips.map((chip) => (
              <PortalBandChip key={chip}>{chip}</PortalBandChip>
            ))}
          </div>
        ) : null}
        {editing && avatarValue ? (
          <button
            type="button"
            className="mt-2 inline-flex items-center gap-1 text-xs text-white/80 transition-colors hover:text-white"
            onClick={() =>
              setValue("avatar", "", {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          >
            <Trash2 className="h-3 w-3" /> Remove photo
          </button>
        ) : null}
        {errors.avatar?.message ? (
          <p className="mt-1 text-xs text-amber-200">
            {String(errors.avatar.message)}
          </p>
        ) : null}
      </PortalPageBand>

      <div
        className={`${PORTAL_CONTAINER_CLASS} grid items-start gap-5 py-5 min-[940px]:grid-cols-[320px_1fr]`}
      >
        {/* Health summary */}
        <motion.aside
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
            <h2
              className="text-[0.875rem] text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              Health summary
            </h2>
            <p className="mt-0.5 text-[0.71875rem] text-gray-500 dark:text-zinc-400">
              Recorded by your clinic
            </p>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-zinc-800">
            {summaryGroups.map((group) => (
              <div key={group.title} className="px-[18px] py-3.5">
                <div className="mb-2 flex items-center gap-2">
                  <div
                    className={`flex h-7 w-7 items-center justify-center rounded-lg ${group.iconBg}`}
                  >
                    <group.icon className={`h-3.5 w-3.5 ${group.iconClass}`} />
                  </div>
                  <span
                    className="text-[0.78125rem] text-gray-700 dark:text-zinc-300"
                    style={{ fontWeight: 600 }}
                  >
                    {group.title}
                  </span>
                  <span className="ml-auto text-[0.6875rem] text-gray-400">
                    {group.items.length}
                  </span>
                </div>
                {group.items.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {group.items.map((item) => (
                      <span
                        key={item}
                        className={`rounded-full border px-2 py-0.5 text-[0.6875rem] ${group.chipClass}`}
                      >
                        {item}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[0.75rem] text-gray-400 dark:text-zinc-500">
                    None recorded
                  </p>
                )}
              </div>
            ))}
          </div>
        </motion.aside>

        {/* Detail sections */}
        <div className="grid gap-5 md:grid-cols-2">
          {sections.map((section, si) => (
            <motion.section
              key={section.title}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.05 + si * 0.05, duration: 0.35 }}
              className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="flex items-center gap-2.5 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-lg ${section.bg}`}
                >
                  <section.icon className={`h-4 w-4 ${section.color}`} />
                </div>
                <h3
                  className="text-[0.875rem] text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {section.title}
                </h3>
              </div>
              <div className="grid gap-x-5 gap-y-3.5 px-[18px] py-4 sm:grid-cols-2">
                {section.fields.map((field) => (
                  <div key={field.label} className="min-w-0">
                    <p
                      className="mb-1 flex items-center gap-1.5 text-[0.625rem] uppercase tracking-wider text-gray-600 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      <field.icon className="h-3 w-3" />
                      {field.label}
                    </p>
                    {editing && !field.readOnly ? (
                      <>
                        {(() => {
                          const fieldName =
                            field.key as keyof PatientProfileFormValues;
                          const options = SELECT_FIELD_OPTIONS[fieldName];
                          if (options) {
                            return (
                              <Controller
                                control={control}
                                name={fieldName}
                                render={({ field: selectField }) => (
                                  <Select
                                    value={String(selectField.value ?? "")}
                                    onValueChange={selectField.onChange}
                                  >
                                    <SelectTrigger className="h-9 rounded-lg text-sm">
                                      <SelectValue
                                        placeholder={`Select ${field.label.toLowerCase()}`}
                                      />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {options.map((option) => (
                                        <SelectItem key={option} value={option}>
                                          {option}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                )}
                              />
                            );
                          }
                          const registration =
                            field.key === "phone"
                              ? phoneRegister
                              : field.key === "emergencyPhone"
                                ? emergencyPhoneRegister
                                : field.key === "alternatePhone"
                                  ? alternatePhoneRegister
                                  : register(fieldName);
                          const isPhoneField = PHONE_FIELD_KEYS.has(field.key);

                          return (
                            <Input
                              {...registration}
                              type={field.type === "date" ? "date" : "text"}
                              maxLength={FIELD_MAX_LENGTHS[fieldName]}
                              inputMode={isPhoneField ? "tel" : undefined}
                              autoComplete={isPhoneField ? "tel" : undefined}
                              className="h-9 rounded-lg text-sm"
                            />
                          );
                        })()}
                        {errors[field.key as keyof PatientProfileFormValues]
                          ?.message ? (
                          <p className="mt-1 text-xs text-red-500">
                            {String(
                              errors[field.key as keyof PatientProfileFormValues]
                                ?.message,
                            )}
                          </p>
                        ) : null}
                      </>
                    ) : field.value ? (
                      <p
                        className="break-words text-[0.875rem] text-gray-900 [overflow-wrap:anywhere] dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {field.type === "date"
                          ? new Date(field.value).toLocaleDateString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                            })
                          : field.value}
                      </p>
                    ) : (
                      <p className="text-[0.8125rem] text-gray-300 dark:text-zinc-600">
                        Not added
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </motion.section>
          ))}

          {clinicSections.map((section, si) => {
            const SectionIcon = CLINIC_SECTION_ICONS[section.title] ?? FileText;
            return (
              <motion.section
                key={section.title}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 + si * 0.05, duration: 0.35 }}
                className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              >
                <div className="flex items-center gap-2.5 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10">
                    <SectionIcon className="h-4 w-4 text-[var(--brand-primary)]" />
                  </div>
                  <div>
                    <h3
                      className="text-[0.875rem] text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {section.title}
                    </h3>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      Recorded by your clinic
                    </p>
                  </div>
                </div>
                <div className="grid gap-x-5 gap-y-3.5 px-[18px] py-4 sm:grid-cols-2">
                  {section.fields.map((field) => (
                    <div
                      key={field.label}
                      className={`min-w-0 ${
                        field.label === "Description" ? "sm:col-span-2" : ""
                      }`}
                    >
                      <p
                        className="mb-1 text-[0.625rem] uppercase tracking-wider text-gray-600 dark:text-zinc-400"
                        style={{ fontWeight: 600 }}
                      >
                        {field.label}
                      </p>
                      {field.items && field.items.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {field.items.map((item) => (
                            <span
                              key={item}
                              className="rounded-full border border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[0.6875rem] text-[var(--brand-primary)]"
                            >
                              {item}
                            </span>
                          ))}
                        </div>
                      ) : field.value ? (
                        <p
                          className="break-words text-[0.875rem] text-gray-900 [overflow-wrap:anywhere] dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {field.value}
                        </p>
                      ) : (
                        <p className="text-[0.8125rem] text-gray-300 dark:text-zinc-600">
                          Not recorded
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </motion.section>
            );
          })}

          {/* The intake form scan, consent forms and other files on record. */}
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.35 }}
            className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
          >
            <div className="flex items-center gap-2.5 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10">
                <FolderOpen className="h-4 w-4 text-[var(--brand-primary)]" />
              </div>
              <h3
                className="text-[0.875rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Documents
              </h3>
              <span className="ml-auto text-[0.6875rem] text-gray-400">
                {documents.length}
              </span>
              <PortalDocumentUpload />
            </div>
            {documents.length === 0 ? (
              <p className="px-[18px] py-4 text-[0.8125rem] text-gray-300 dark:text-zinc-600">
                No documents on file
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
                {documents.map((document) => (
                  <li
                    key={document.id}
                    className="flex items-center gap-3 px-[18px] py-2.5"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                    <div className="min-w-0 flex-1">
                      <a
                        href={document.fileUrl ?? undefined}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-[0.8125rem] text-gray-900 hover:text-[var(--brand-primary)] hover:underline dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {document.title || "Untitled document"}
                      </a>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        {[document.type, formatRecordDate(document.date)]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <a
                      href={document.fileUrl ?? undefined}
                      download
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Download ${document.title}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-[var(--brand-primary)]/10 hover:text-[var(--brand-primary)]"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    {document.canDelete && document.documentId ? (
                      <button
                        type="button"
                        onClick={() => void handleDeleteDocument(document)}
                        disabled={deletingDocumentId !== null}
                        aria-label={`Delete ${document.title}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                      >
                        {deletingDocumentId === document.documentId ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </motion.section>
        </div>
      </div>

      {editing ? (
        <div className="sticky bottom-0 z-20 border-t border-gray-200 bg-white/95 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/95">
          <div
            className={`${PORTAL_CONTAINER_CLASS} flex items-center justify-end gap-2 py-3`}
          >
            <span className="mr-auto text-[0.75rem] text-gray-500 dark:text-zinc-400">
              Editing your profile
            </span>
            <Button
              variant="outline"
              type="button"
              className="rounded-full"
              onClick={cancelEditing}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
            >
              <Save className="mr-1.5 h-4 w-4" /> Save changes
            </Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
