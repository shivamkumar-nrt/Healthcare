import { z } from "zod";

export const PATIENT_PROFILE_MAX_LENGTHS = {
  fullName: 160,
  gender: 20,
  bloodGroup: 10,
  address: 255,
  city: 120,
  state: 120,
  pincode: 20,
  emergencyContact: 160,
  relationship: 80,
  insuranceProvider: 160,
  policyNumber: 120,
  occupation: 120,
  avatar: 3000000,
} as const;

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/** The same choices the clinic's own patient form offers. */
export const PATIENT_GENDER_OPTIONS = ["Male", "Female", "Other"] as const;
export const PATIENT_BLOOD_GROUP_OPTIONS = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
] as const;

/** Letters (any script), spaces and the punctuation names use. */
const NAME_TEXT_REGEX = /^[\p{L}][\p{L}\p{M} .'-]*$/u;
/** Insurer policy numbers: letters, digits and - / . separators. */
const POLICY_NUMBER_REGEX = /^[A-Za-z0-9][A-Za-z0-9 ./-]*$/;
const PINCODE_REGEX = /^\d{4,10}$/;

function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Empty is allowed (the field is optional); anything else must match. */
const optionalMatching = (regex: RegExp) => (value?: string) =>
  !value || regex.test(value);

/**
 * A stored gender in the select's spelling ("male" -> "Male"); anything
 * else is left as it is and the form asks for a choice.
 */
export function normalizePatientGender(value?: string | null): string {
  const trimmed = value?.trim() ?? "";
  return (
    PATIENT_GENDER_OPTIONS.find(
      (option) => option.toLowerCase() === trimmed.toLowerCase(),
    ) ?? trimmed
  );
}

/** A stored blood group in the select's spelling ("b +ve" -> "B+"). */
export function normalizePatientBloodGroup(value?: string | null): string {
  const compact = (value ?? "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/(POSITIVE|POS|\+VE)$/, "+")
    .replace(/(NEGATIVE|NEG|-VE)$/, "-");
  const known = PATIENT_BLOOD_GROUP_OPTIONS.find(
    (option) => option === compact,
  );
  return known ?? (value?.trim() ?? "");
}

export const patientProfileSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(1, "Full name is required")
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.fullName,
      `Full name must be at most ${PATIENT_PROFILE_MAX_LENGTHS.fullName} characters`,
    )
    .refine(
      (value) => value.length >= 2,
      "Full name must be at least 2 characters",
    )
    .refine(
      (value) => NAME_TEXT_REGEX.test(value),
      "Full name can contain only letters, spaces and . ' -",
    ),
  email: z.string().trim().email("Enter a valid email address"),
  phone: z.string().trim().min(1, "Phone number is required"),
  gender: z
    .string()
    .trim()
    .min(1, "Gender is required")
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.gender,
      `Gender must be at most ${PATIENT_PROFILE_MAX_LENGTHS.gender} characters`,
    )
    .refine(
      (value) => (PATIENT_GENDER_OPTIONS as readonly string[]).includes(value),
      "Select a gender from the list",
    ),
  dateOfBirth: z
    .string()
    .trim()
    .min(1, "Date of birth is required")
    .regex(DATE_ONLY_REGEX, "Enter a valid date of birth")
    .refine(
      (value) => value <= todayIsoDate(),
      "Date of birth cannot be in the future",
    ),
  bloodGroup: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.bloodGroup,
      `Blood group must be at most ${PATIENT_PROFILE_MAX_LENGTHS.bloodGroup} characters`,
    )
    .refine(
      (value) =>
        !value ||
        (PATIENT_BLOOD_GROUP_OPTIONS as readonly string[]).includes(value),
      "Select a blood group from the list",
    )
    .optional(),
  address: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.address,
      `Address must be at most ${PATIENT_PROFILE_MAX_LENGTHS.address} characters`,
    )
    .optional(),
  city: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.city,
      `City must be at most ${PATIENT_PROFILE_MAX_LENGTHS.city} characters`,
    )
    .refine(
      optionalMatching(NAME_TEXT_REGEX),
      "City can contain only letters and spaces",
    )
    .optional(),
  state: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.state,
      `State must be at most ${PATIENT_PROFILE_MAX_LENGTHS.state} characters`,
    )
    .refine(
      optionalMatching(NAME_TEXT_REGEX),
      "State can contain only letters and spaces",
    )
    .optional(),
  pincode: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.pincode,
      `PIN code must be at most ${PATIENT_PROFILE_MAX_LENGTHS.pincode} characters`,
    )
    .refine(
      optionalMatching(PINCODE_REGEX),
      "Enter a valid PIN code (digits only)",
    )
    .optional(),
  emergencyContact: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.emergencyContact,
      `Emergency contact must be at most ${PATIENT_PROFILE_MAX_LENGTHS.emergencyContact} characters`,
    )
    .refine(
      optionalMatching(NAME_TEXT_REGEX),
      "Emergency contact name can contain only letters and spaces",
    )
    .optional(),
  emergencyPhone: z.string().trim().optional(),
  // Checked against the clinic's phone rules on submit, as emergencyPhone is.
  alternatePhone: z.string().trim().optional(),
  occupation: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.occupation,
      `Occupation must be at most ${PATIENT_PROFILE_MAX_LENGTHS.occupation} characters`,
    )
    .refine(optionalMatching(/\p{L}/u), "Enter your occupation in words")
    .optional(),
  relationship: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.relationship,
      `Relationship must be at most ${PATIENT_PROFILE_MAX_LENGTHS.relationship} characters`,
    )
    .refine(
      optionalMatching(NAME_TEXT_REGEX),
      "Relationship can contain only letters and spaces",
    )
    .optional(),
  insuranceProvider: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.insuranceProvider,
      `Insurance provider must be at most ${PATIENT_PROFILE_MAX_LENGTHS.insuranceProvider} characters`,
    )
    .refine(
      optionalMatching(/\p{L}/u),
      "Enter the insurance provider's name",
    )
    .optional(),
  policyNumber: z
    .string()
    .trim()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.policyNumber,
      `Policy number must be at most ${PATIENT_PROFILE_MAX_LENGTHS.policyNumber} characters`,
    )
    .refine(
      optionalMatching(POLICY_NUMBER_REGEX),
      "Policy number can contain only letters, digits, spaces and - / .",
    )
    .optional(),
  insuranceExpiry: z
    .union([
      z.literal(""),
      z.string().trim().regex(DATE_ONLY_REGEX, "Enter a valid expiry date"),
    ])
    .optional(),
  avatar: z
    .string()
    .max(
      PATIENT_PROFILE_MAX_LENGTHS.avatar,
      "Profile image is too large. Use an image under 2 MB.",
    )
    .optional(),
});

export type PatientProfileFormValues = z.infer<typeof patientProfileSchema>;

const SERVER_ERROR_FIELD_MATCHERS: Array<{
  field: keyof PatientProfileFormValues;
  patterns: string[];
}> = [
  { field: "fullName", patterns: ["fullname", "full name"] },
  { field: "email", patterns: ["email"] },
  // The specific numbers before plain "phone", which every one of them contains.
  {
    field: "emergencyPhone",
    patterns: ["emergencyphone", "emergency phone"],
  },
  {
    field: "alternatePhone",
    patterns: ["alternatephone", "alternate phone", "alternate number"],
  },
  { field: "phone", patterns: ["phone"] },
  { field: "occupation", patterns: ["occupation"] },
  { field: "gender", patterns: ["gender"] },
  { field: "dateOfBirth", patterns: ["dateofbirth", "date of birth"] },
  { field: "bloodGroup", patterns: ["bloodgroup", "blood group"] },
  { field: "address", patterns: ["address"] },
  { field: "city", patterns: ["city"] },
  { field: "state", patterns: ["state"] },
  { field: "pincode", patterns: ["pincode", "pin code"] },
  {
    field: "emergencyContact",
    patterns: ["emergencycontact", "emergency contact"],
  },
  { field: "relationship", patterns: ["relationship"] },
  {
    field: "insuranceProvider",
    patterns: ["insuranceprovider", "insurance provider"],
  },
  { field: "policyNumber", patterns: ["policynumber", "policy number"] },
  {
    field: "insuranceExpiry",
    patterns: ["insuranceexpiry", "insurance expiry"],
  },
  { field: "avatar", patterns: ["avatar", "profile image"] },
];

/**
 * The form field a server message is about, or null when it names none.
 *
 * Unmatched messages used to land on Full name, so a refusal about something
 * else entirely (a blood group, a duplicate phone, a request that was too
 * large) was shown under the wrong field.
 */
export function resolvePatientProfileServerErrorField(
  message: string,
): keyof PatientProfileFormValues | null {
  const lowered = message.toLowerCase();
  const match = SERVER_ERROR_FIELD_MATCHERS.find(({ patterns }) =>
    patterns.some((pattern) => lowered.includes(pattern)),
  );

  return match?.field ?? null;
}
