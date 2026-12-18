import { z } from "zod";
import type { UserItem } from "@/services/users.service";

export const staffFormSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().email("Enter a valid email address"),
  phoneNumber: z.string().trim().max(20).optional().or(z.literal("")),
  password: z
    .string()
    .trim()
    .min(8, "Password must be at least 8 characters")
    .optional()
    .or(z.literal("")),
  isActive: z.boolean(),
  bio: z.string().trim().max(500).optional().or(z.literal("")),
  roleId: z.string().trim().min(1, "Role is required"),
  departmentId: z.string().trim().optional().or(z.literal("")),
  branchId: z.string().trim().optional().or(z.literal("")),
  branchIds: z.array(z.string().trim()),
  primaryBranchId: z.string().trim().optional().or(z.literal("")),
  designation: z.string().trim().max(120).optional().or(z.literal("")),
  specialization: z.string().trim().max(160).optional().or(z.literal("")),
  licenseNo: z.string().trim().max(120).optional().or(z.literal("")),
  qualification: z.string().trim().max(160).optional().or(z.literal("")),
  experience: z.string().trim().max(120).optional().or(z.literal("")),
  consultationFee: z
    .string()
    .trim()
    .refine((value) => value === "" || !Number.isNaN(Number(value)), {
      message: "Consultation fee must be a number",
    }),
  workingDays: z.string().trim().max(120).optional().or(z.literal("")),
  workingHours: z.string().trim().max(120).optional().or(z.literal("")),
  emergencyContactName: z.string().trim().max(120).optional().or(z.literal("")),
  emergencyContactPhone: z.string().trim().max(20).optional().or(z.literal("")),
  emergencyContactRelation: z
    .string()
    .trim()
    .max(80)
    .optional()
    .or(z.literal("")),
});

export type StaffFormValues = z.infer<typeof staffFormSchema>;
export type StaffFormFieldName = keyof StaffFormValues;
export interface PasswordVisibilityToggleState {
  inputType: "password" | "text";
  toggleLabel: string;
  toggleTitle: string;
}

const STAFF_API_FIELD_MATCHERS: Array<{
  field: StaffFormFieldName;
  patterns: string[];
}> = [
  {
    field: "emergencyContactPhone",
    patterns: ["emergencycontactphone", "emergency contact phone"],
  },
  {
    field: "emergencyContactName",
    patterns: ["emergencycontactname", "emergency contact name"],
  },
  {
    field: "emergencyContactRelation",
    patterns: [
      "emergencycontactrelation",
      "emergency contact relation",
      "relationship",
    ],
  },
  {
    field: "consultationFee",
    patterns: ["consultation fee", "consultationfee"],
  },
  {
    field: "phoneNumber",
    patterns: ["phonenumber", "phone number"],
  },
  {
    field: "fullName",
    patterns: ["fullname", "full name"],
  },
  {
    field: "departmentId",
    patterns: ["department"],
  },
  {
    field: "branchId",
    patterns: ["branch"],
  },
  {
    field: "roleId",
    patterns: ["role"],
  },
  {
    field: "designation",
    patterns: ["designation"],
  },
  {
    field: "specialization",
    patterns: ["specialization"],
  },
  {
    field: "licenseNo",
    patterns: ["licenseno", "license no", "license / registration", "license"],
  },
  {
    field: "qualification",
    patterns: ["qualification"],
  },
  {
    field: "experience",
    patterns: ["experience"],
  },
  {
    field: "workingDays",
    patterns: ["workingdays", "working days"],
  },
  {
    field: "workingHours",
    patterns: ["workinghours", "working hours"],
  },
  {
    field: "bio",
    patterns: ["bio"],
  },
  {
    field: "password",
    patterns: ["password"],
  },
  {
    field: "email",
    patterns: ["email"],
  },
];

// Predefined clinical roles the backend treats like the legacy "Doctor" role
// (schedulable, patient-facing). Kept in sync with the backend
// TENANT_CLINICIAN_ROLE_NAMES so the staff form shows the same required fields
// (consultation fee, department, designation, etc.) the backend enforces —
// otherwise those roles fail to create with a hidden-field validation error.
const CLINICIAN_ROLE_NAMES = [
  "dermatologist",
  "aesthetic consultant",
  "aesthetic consultant / counsellor",
  "therapist",
];

export function isDoctorRoleName(roleName?: string | null): boolean {
  const normalized = (roleName ?? "").trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return (
    normalized.includes("doctor") || CLINICIAN_ROLE_NAMES.includes(normalized)
  );
}

/**
 * The staff category a system role stands for (16-10-2026).
 *
 * The category used to be picked by hand on Role & posting, beside the system
 * role that already says the same thing, and the two could disagree. It is now
 * read off the role. It still decides which credentials are asked for and
 * whether the member gets a public profile, so it is kept on the record. A
 * doctor's saved clinician category (dermatologist or aesthetic physician) is
 * kept, since the role cannot tell the two apart.
 */
export function staffCategoryForRoleName(
  roleName: string | null | undefined,
  current?: string | null,
): string {
  const name = (roleName ?? "").trim().toLowerCase();
  if (!name) {
    return current ?? "";
  }
  if (name.includes("therapist") || name.includes("technician")) {
    return "therapist";
  }
  if (name.includes("pharmac")) {
    return "pharmacist";
  }
  if (name.includes("nurse")) {
    return "nurse";
  }
  if (name === "aesthetic consultant") {
    // Booked like a doctor (Booking setup, profile), but a consultant need not
    // hold a medical registration, so they are not filed as an aesthetic
    // physician: that category makes the registration number compulsory.
    return current === "dermatologist" || current === "aesthetic_physician"
      ? current
      : "management";
  }
  if (isDoctorRoleName(name)) {
    if (current === "dermatologist" || current === "aesthetic_physician") {
      return current;
    }
    return name.includes("aesthetic") ? "aesthetic_physician" : "dermatologist";
  }
  if (
    name.includes("reception") ||
    name.includes("front") ||
    name.includes("crm") ||
    name.includes("calling")
  ) {
    return "front_office";
  }
  return "management";
}

/**
 * The fields the staff form itself asks a doctor for.

 *
 * This gate is older than the onboarding wizard that now hosts it, and it kept
 * demanding four fields the wizard has no input for anywhere — consultation
 * fee, experience, licence number and qualification. None could ever be filled,
 * so no doctor could be registered at all, and the refusal pointed at Role &
 * posting, where those fields do not live either. The API treats all four as
 * optional, and the wizard collects the clinical two in its own shape — the
 * undergraduate degree and the council registrations on Credentials — so what
 * is required here is now only what Role & posting actually shows.
 *
 * The qualification a clinician must hold is still required; it is checked
 * against the field that collects it, in `getClinicianCredentialErrors`.
 */
export function getDoctorRequiredFieldErrors(
  values: Pick<
    StaffFormValues,
    | "branchId"
    | "branchIds"
    | "primaryBranchId"
    | "departmentId"
    | "designation"
    | "specialization"
  >,
  isDoctor: boolean,
): Partial<Record<StaffFormFieldName, string>> {
  const errors: Partial<Record<StaffFormFieldName, string>> = {};
  const selectedBranchIds =
    values.branchIds.length > 0
      ? values.branchIds
      : values.branchId
        ? [values.branchId]
        : [];

  /*
   * Branch rules are no longer role-shaped. Every staff member needs one
   * primary branch and may cover any number of others; pinning non-doctors to
   * exactly one meant a receptionist working across two could not be recorded
   * at all, and the clinic kept a second account for the same person.
   */
  if (selectedBranchIds.length === 0) {
    errors.branchId = "Select at least one branch";
  } else if (
    values.primaryBranchId &&
    !selectedBranchIds.includes(values.primaryBranchId)
  ) {
    errors.primaryBranchId = "Primary branch must be one of the branches above";
  }

  if (!isDoctor) {
    return errors;
  }

  // Every field below is on Role & posting, which is where a failure here
  // sends the member — that is the whole reason the list is limited to them.
  const requiredDoctorFields: Array<{
    field: "departmentId" | "designation" | "specialization";
    message: string;
  }> = [
    {
      field: "departmentId",
      message: "Department is required for doctor staff",
    },
    {
      field: "designation",
      message: "Designation is required for doctor staff",
    },
    {
      field: "specialization",
      message: "Specialization is required for doctor staff",
    },
  ];

  for (const requiredField of requiredDoctorFields) {
    const value = values[requiredField.field];
    if (typeof value === "string" && !value.trim()) {
      errors[requiredField.field] = requiredField.message;
    }
  }

  return errors;
}

/** What the Credentials and Public profile steps hold for a staff member. */
export interface ClinicianCredentialValues {
  undergraduate: { title: string };
  highestQualification: { title: string };
  councilRegistrations: Array<{
    councilName: string;
    registrationNumber: string;
  }>;
  yearsInPractice: string | number;
}

/**
 * Which credential fields the wizard actually puts on screen for a category.
 *
 * The Credentials step renders a different block per staff category, and the
 * Public profile step is skipped entirely for the categories that never reach
 * the booking site. So "what a doctor must supply" is not one fixed list — it
 * is whatever the screens in front of this particular member are asking for.
 *
 * Getting this wrong is not a small thing: a rule naming a field the step does
 * not render is exactly the trap this whole area had, refusing a form that
 * looked complete and pointing at nothing the person could fill.
 */
export function staffCredentialFields(staffCategory: string | undefined): {
  qualification: string | null;
  licence: string | null;
  /** The pharmacist block takes a number with no council beside it. */
  licenceNeedsCouncil: boolean;
  experience: string | null;
} {
  const isClinician =
    staffCategory === "dermatologist" ||
    staffCategory === "aesthetic_physician";
  const isPharmacist = staffCategory === "pharmacist";
  const isTherapist = staffCategory === "therapist";
  // Only these reach the patient-facing site, and only they are shown step 5.
  const hasPublicProfile = isClinician || isTherapist;

  return {
    qualification: isClinician
      ? "onboarding.undergraduate.title"
      : isTherapist
        ? null
        : "onboarding.highestQualification.title",
    licence:
      isClinician || isPharmacist
        ? "onboarding.councilRegistrations.0.registrationNumber"
        : null,
    licenceNeedsCouncil: isClinician,
    experience: hasPublicProfile ? "onboarding.yearsInPractice" : null,
  };
}

/**
 * The credentials a doctor must hold, asked for only where they are shown.
 *
 * These mirror what the API reads — a qualification, a licence and an
 * experience — but named as the wizard names them for this member's category,
 * because that is the field a person can actually type into. A category whose
 * step never renders one of the three is not asked for it, here or on the
 * server.
 *
 * Returned keyed by form path so the caller can put each error on its field
 * and open the step that holds it.
 */
export function getClinicianCredentialErrors(
  values: ClinicianCredentialValues,
  isDoctor: boolean,
  staffCategory?: string,
): Record<string, string> {
  if (!isDoctor) {
    return {};
  }

  const shown = staffCredentialFields(staffCategory);
  const errors: Record<string, string> = {};

  if (shown.qualification) {
    const filled =
      shown.qualification === "onboarding.undergraduate.title"
        ? values.undergraduate.title.trim()
        : values.highestQualification.title.trim();
    if (!filled) {
      errors[shown.qualification] =
        shown.qualification === "onboarding.undergraduate.title"
          ? "Undergraduate degree is required for doctor staff"
          : "Qualification is required for doctor staff";
    }
  }

  if (shown.licence) {
    /*
     * A clinician's registration needs both halves.
     *
     * The payload drops any row missing either the council or the number, so a
     * number typed beside an empty council reaches the server as no
     * registration at all — and the server then refuses over the very number
     * the person can see on screen. The pharmacist block has no council beside
     * it, so there only the number is asked for.
     */
    const complete = values.councilRegistrations.some((entry) =>
      shown.licenceNeedsCouncil
        ? entry.councilName?.trim() && entry.registrationNumber?.trim()
        : entry.registrationNumber?.trim(),
    );

    if (!complete) {
      const partial = shown.licenceNeedsCouncil
        ? values.councilRegistrations.findIndex(
            (entry) =>
              entry.registrationNumber?.trim() && !entry.councilName?.trim(),
          )
        : -1;
      if (partial >= 0) {
        errors[`onboarding.councilRegistrations.${partial}.councilName`] =
          "Select the council this registration number belongs to";
      } else {
        errors[shown.licence] =
          "A council registration number is required for doctor staff";
      }
    }
  }

  if (shown.experience && !String(values.yearsInPractice ?? "").trim()) {
    errors[shown.experience] = "Years in practice is required for doctor staff";
  }

  return errors;
}

/**
 * What is still required on the given wizard steps, keyed by form path.
 *
 * The same rules submitting applies (Role & posting fields for doctors, and a
 * clinician's degree, council registration and years in practice), limited to
 * the steps named, so Continue can refuse to leave a step that is not done
 * instead of letting the member find out only at the end.
 */
export function getStepBlockers(
  values: Pick<
    StaffFormValues,
    | "branchId"
    | "branchIds"
    | "primaryBranchId"
    | "departmentId"
    | "designation"
    | "specialization"
  > & {
    onboarding: ClinicianCredentialValues & { staffCategory?: string };
  },
  isDoctor: boolean,
  stepIds: readonly string[],
): Record<string, string> {
  const steps = new Set(stepIds);
  const all: Record<string, string> = {
    ...(getDoctorRequiredFieldErrors(values, isDoctor) as Record<
      string,
      string
    >),
    ...getClinicianCredentialErrors(
      {
        undergraduate: values.onboarding.undergraduate,
        highestQualification: values.onboarding.highestQualification,
        councilRegistrations: values.onboarding.councilRegistrations,
        yearsInPractice: values.onboarding.yearsInPractice,
      },
      isDoctor,
      values.onboarding.staffCategory,
    ),
  };
  return Object.fromEntries(
    Object.entries(all).filter(([field]) => {
      const target = resolveStaffErrorStep([field]);
      return target !== null && steps.has(target.step);
    }),
  );
}

/**
 * Which step of the wizard owns a field, so a refusal can open it.
 *
 * A wizard splits one form across six screens but validates it as one, so a
 * field failing on a screen the member is not looking at produces nothing they
 * can see — no message, no red field, a dead button. `roleId` did exactly that:
 * required, living on Role & posting, and silently refusing every Save as
 * draft pressed from Identity.
 */
export const STAFF_FIELD_STEPS: Array<{
  step: "identity" | "role" | "credentials" | "booking" | "profile" | "consent";
  /** Matched as a prefix, so `onboarding.undergraduate.title` finds its step. */
  fields: string[];
}> = [
  {
    step: "identity",
    fields: [
      "fullName",
      "email",
      "phoneNumber",
      "password",
      "emergencyContact",
      "onboarding.displayName",
      "onboarding.dateOfBirth",
      "onboarding.gender",
    ],
  },
  {
    step: "role",
    fields: [
      "roleId",
      "departmentId",
      "branchId",
      "branchIds",
      "primaryBranchId",
      "designation",
      "specialization",
      "reportsTo",
      "employmentType",
      "onboarding.employment",
      "onboarding.dateOfJoining",
    ],
  },
  {
    step: "credentials",
    fields: [
      "licenseNo",
      "qualification",
      "experience",
      "onboarding.undergraduate",
      "onboarding.postgraduate",
      "onboarding.councilRegistrations",
      "onboarding.highestQualification",
      "onboarding.fellowships",
      "onboarding.certifications",
    ],
  },
  {
    step: "booking",
    fields: [
      "consultationFee",
      "workingDays",
      "workingHours",
      "onboarding.schedule",
      "onboarding.weeklySchedule",
      "onboarding.scheduleBranchId",
      "onboarding.slotRules",
      "onboarding.consultationTypes",
      "onboarding.recurringDaysOff",
      "onboarding.leaveNoticeDays",
    ],
  },
  {
    step: "profile",
    fields: [
      "bio",
      "onboarding.publicProfile",
      "onboarding.yearsInPractice",
      "onboarding.professionalHeadline",
      "onboarding.profileSummary",
      "onboarding.conditionsTreated",
      "onboarding.consultationLanguages",
      "onboarding.memberships",
      "onboarding.publications",
      "onboarding.awards",
      "onboarding.profileLinks",
    ],
  },
  {
    step: "consent",
    fields: ["onboarding.consents", "onboarding.declaration"],
  },
];

/**
 * The step to open for a set of failed fields, and the field that decided it.
 *
 * Earliest step wins, so a member is sent to the first thing they have to fix
 * rather than the last. Returns null when nothing matches — the caller then
 * says something generic rather than opening an arbitrary step.
 */
export function resolveStaffErrorStep(
  fieldPaths: string[],
): { step: string; field: string } | null {
  for (const { step, fields } of STAFF_FIELD_STEPS) {
    for (const path of fieldPaths) {
      if (fields.some((field) => path === field || path.startsWith(field))) {
        return { step, field: path };
      }
    }
  }
  return null;
}

export function resolveStaffApiValidationFields(
  message: string,
): StaffFormFieldName[] {
  const loweredParts = message
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  const matchedFields = new Set<StaffFormFieldName>();
  for (const part of loweredParts) {
    for (const matcher of STAFF_API_FIELD_MATCHERS) {
      if (matcher.patterns.some((pattern) => part.includes(pattern))) {
        matchedFields.add(matcher.field);
      }
    }
  }

  return [...matchedFields];
}

export function getTemporaryPasswordVisibilityState(
  showPassword: boolean,
): PasswordVisibilityToggleState {
  return showPassword
    ? {
        inputType: "text",
        toggleLabel: "Hide temporary password",
        toggleTitle: "Hide temporary password",
      }
    : {
        inputType: "password",
        toggleLabel: "Show temporary password",
        toggleTitle: "Show temporary password",
      };
}

export const emptyStaffFormValues: StaffFormValues = {
  fullName: "",
  email: "",
  phoneNumber: "",
  password: "",
  isActive: true,
  bio: "",
  roleId: "",
  departmentId: "",
  branchId: "",
  branchIds: [],
  primaryBranchId: "",
  designation: "",
  specialization: "",
  licenseNo: "",
  qualification: "",
  experience: "",
  consultationFee: "",
  workingDays: "",
  workingHours: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  emergencyContactRelation: "",
};

export const toStaffFormValues = (user: UserItem): StaffFormValues => ({
  fullName: user.fullName ?? "",
  email: user.email ?? "",
  phoneNumber: user.phoneNumber ?? "",
  password: "",
  isActive: user.isActive ?? true,
  bio: user.bio ?? "",
  roleId: user.roleId ?? "",
  departmentId: user.departmentId ?? "",
  branchId: user.branchId ?? "",
  branchIds: user.branchIds ?? (user.branchId ? [user.branchId] : []),
  primaryBranchId: user.primaryBranchId ?? user.branchId ?? "",
  designation: user.designation ?? "",
  specialization: user.specialization ?? "",
  licenseNo: user.licenseNo ?? "",
  qualification: user.qualification ?? "",
  experience: user.experience ?? "",
  consultationFee:
    user.consultationFee != null ? String(user.consultationFee) : "",
  workingDays: user.workingDays ?? "",
  workingHours: user.workingHours ?? "",
  emergencyContactName: user.emergencyContactName ?? "",
  emergencyContactPhone: user.emergencyContactPhone ?? "",
  emergencyContactRelation: user.emergencyContactRelation ?? "",
});
