/**
 * The staff form behind Administration → Users: its values, its checks, the
 * body it sends, and how a refusal from the API is put back on a field.
 *
 * Mirrors the EMR's short staff form (frontend `team/staff-form.ts` and the
 * submit in `StaffFormModal.tsx`) against `CreateUserDto` / `UpdateUserDto`:
 *
 *   - field names are the DTO's own - `fullName`, `phoneNumber`, `roleId`,
 *     `departmentId`, `branchIds`, `primaryBranchId`, ...;
 *   - the password is a temporary one the admin types, required on create and
 *     optional on edit (sent only to reset it), exactly as the EMR does. It is
 *     never read back from the API, never prefilled and never logged;
 *   - `staffOnboarding` (the six-step wizard's payload) is never sent, which
 *     the DTO documents as "the short form was used" and, on update, leaves
 *     the stored onboarding untouched.
 */

export interface UserFormValues {
  fullName: string;
  email: string;
  phoneNumber: string;
  /** A temporary password. Required to create, optional to reset on edit. */
  password: string;
  roleId: string;
  departmentId: string;
  branchIds: string[];
  primaryBranchId: string;
  designation: string;
  specialization: string;
  qualification: string;
  licenseNo: string;
  /** Only sent on create; an existing user's status moves through PATCH :id/status. */
  isActive: boolean;
}

export type UserFormField = keyof UserFormValues;
export type UserFormErrors = Partial<Record<UserFormField, string>>;

export const EMPTY_USER_FORM: UserFormValues = {
  fullName: '',
  email: '',
  phoneNumber: '',
  password: '',
  roleId: '',
  departmentId: '',
  branchIds: [],
  primaryBranchId: '',
  designation: '',
  specialization: '',
  qualification: '',
  licenseNo: '',
  isActive: true,
};

/** The fields of `GET users/:id` the form reads. The password is never among them. */
export interface UserDetailForForm {
  fullName: string | null;
  email: string | null;
  phoneNumber: string | null;
  roleId: string | null;
  departmentId: string | null;
  branchId: string | null;
  branchIds?: string[] | null;
  primaryBranchId?: string | null;
  designation: string | null;
  specialization: string | null;
  qualification: string | null;
  licenseNo: string | null;
  isActive: boolean;
}

export function toUserFormValues(user: UserDetailForForm): UserFormValues {
  const branchIds = user.branchIds?.length ? user.branchIds : user.branchId ? [user.branchId] : [];
  return {
    fullName: user.fullName ?? '',
    email: user.email ?? '',
    phoneNumber: user.phoneNumber ?? '',
    password: '',
    roleId: user.roleId ?? '',
    departmentId: user.departmentId ?? '',
    branchIds,
    primaryBranchId: user.primaryBranchId ?? user.branchId ?? '',
    designation: user.designation ?? '',
    specialization: user.specialization ?? '',
    qualification: user.qualification ?? '',
    licenseNo: user.licenseNo ?? '',
    isActive: user.isActive,
  };
}

/**
 * The roles the backend treats as clinicians (`isDoctorRole`): any name with
 * "doctor" in it, plus the predefined clinical roles. These need the doctor
 * fields below or the API refuses the save.
 */
const CLINICIAN_ROLE_NAMES = [
  'dermatologist',
  'aesthetic consultant',
  'aesthetic consultant / counsellor',
  'therapist',
];

export function isDoctorRoleName(roleName: string | null | undefined): boolean {
  const normalized = (roleName ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized.includes('doctor') || CLINICIAN_ROLE_NAMES.includes(normalized);
}

/** `isIndiaPhoneNumber` in the backend: 10 digits, or 12 starting with 91. */
export function isIndiaPhoneNumber(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  return digits.length === 10 || (digits.startsWith('91') && digits.length === 12);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * What the API would refuse, said before the request is made.
 *
 * The limits are the DTO's (`@MinLength`, `@MaxLength`, `@IsEmail`,
 * `@IsIndiaPhoneNumber`) and the service's (at least one branch; for a doctor,
 * department, designation, specialization and qualification - the ones it
 * demands when no onboarding category is sent).
 */
export function validateUserForm(
  values: UserFormValues,
  options: { isEditing: boolean; isDoctor: boolean },
): UserFormErrors {
  const errors: UserFormErrors = {};
  const fullName = values.fullName.trim();
  if (fullName.length < 2) errors.fullName = 'Full name is required (at least 2 characters).';
  else if (fullName.length > 120) errors.fullName = 'Full name cannot exceed 120 characters.';

  if (!EMAIL_PATTERN.test(values.email.trim())) errors.email = 'Enter a valid email address.';

  const phone = values.phoneNumber.trim();
  if (phone && (phone.length > 20 || !isIndiaPhoneNumber(phone))) {
    errors.phoneNumber = 'Enter a valid Indian phone number.';
  }

  const password = values.password.trim();
  if (!options.isEditing && !password) {
    errors.password = 'Temporary password is required.';
  } else if (password && password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  } else if (password.length > 72) {
    errors.password = 'Password cannot exceed 72 characters.';
  }

  if (!values.roleId) errors.roleId = 'Role is required.';

  if (values.branchIds.length === 0) {
    errors.branchIds = 'Select at least one branch.';
  } else if (values.primaryBranchId && !values.branchIds.includes(values.primaryBranchId)) {
    errors.primaryBranchId = 'Primary branch must be one of the selected branches.';
  }

  const maxLengths: Array<[UserFormField, number, string]> = [
    ['designation', 120, 'Designation'],
    ['specialization', 160, 'Specialization'],
    ['qualification', 160, 'Qualification'],
    ['licenseNo', 120, 'Licence number'],
  ];
  for (const [field, max, label] of maxLengths) {
    const value = String(values[field]).trim();
    if (value.length > max) errors[field] = `${label} cannot exceed ${max} characters.`;
  }

  if (options.isDoctor) {
    const required: Array<[UserFormField, string]> = [
      ['departmentId', 'Department is required for doctor staff.'],
      ['designation', 'Designation is required for doctor staff.'],
      ['specialization', 'Specialization is required for doctor staff.'],
      ['qualification', 'Qualification is required for doctor staff.'],
    ];
    for (const [field, message] of required) {
      if (!errors[field] && !String(values[field]).trim()) errors[field] = message;
    }
  }

  return errors;
}

export interface UserPayload {
  fullName: string;
  email: string;
  phoneNumber?: string;
  password?: string;
  roleId: string;
  departmentId?: string;
  branchIds: string[];
  primaryBranchId?: string;
  designation?: string;
  specialization?: string;
  qualification?: string;
  licenseNo?: string;
  isActive?: boolean;
}

/**
 * The request body, as the EMR builds it: trimmed, and an empty optional field
 * left out (`|| undefined`) rather than sent as "", which the DTO would refuse
 * (`@IsUUID`, `@IsIndiaPhoneNumber`) and which on update means "leave as is".
 */
export function buildUserPayload(values: UserFormValues, isEditing: boolean): UserPayload {
  const optional = (value: string) => value.trim() || undefined;
  const branchIds = [...new Set(values.branchIds.filter(Boolean))];
  const payload: UserPayload = {
    fullName: values.fullName.trim(),
    email: values.email.trim(),
    phoneNumber: optional(values.phoneNumber),
    roleId: values.roleId,
    departmentId: optional(values.departmentId),
    branchIds,
    // Sent explicitly: left out, the server falls back to branchIds[0].
    primaryBranchId: optional(values.primaryBranchId) ?? branchIds[0],
    designation: optional(values.designation),
    specialization: optional(values.specialization),
    qualification: optional(values.qualification),
    licenseNo: optional(values.licenseNo),
  };
  const password = values.password.trim();
  if (!isEditing) {
    payload.password = password;
    payload.isActive = values.isActive;
  } else if (password) {
    payload.password = password;
  }
  // Undefined keys are dropped by JSON.stringify; removed here too so the
  // object compares cleanly in tests.
  for (const key of Object.keys(payload) as Array<keyof UserPayload>) {
    if (payload[key] === undefined) delete payload[key];
  }
  return payload;
}

/**
 * Which fields an API refusal is about.
 *
 * The API answers a validation failure with class-validator's messages joined
 * by commas ("phoneNumber must be a valid Indian phone number., email must be
 * an email") and a rule failure with a sentence ("Email already exists...").
 * Same matching as the EMR's `resolveStaffApiValidationFields`: each part is
 * matched against the field names and the words the service uses.
 */
const FIELD_MATCHERS: Array<{ field: UserFormField; patterns: string[] }> = [
  { field: 'phoneNumber', patterns: ['phonenumber', 'phone number'] },
  { field: 'fullName', patterns: ['fullname', 'full name'] },
  { field: 'primaryBranchId', patterns: ['primarybranch', 'primary branch'] },
  { field: 'branchIds', patterns: ['branch'] },
  { field: 'departmentId', patterns: ['department'] },
  { field: 'roleId', patterns: ['role'] },
  { field: 'designation', patterns: ['designation'] },
  { field: 'specialization', patterns: ['specialization'] },
  { field: 'licenseNo', patterns: ['licenseno', 'license no', 'license / registration', 'license'] },
  { field: 'qualification', patterns: ['qualification'] },
  { field: 'password', patterns: ['password'] },
  { field: 'email', patterns: ['email'] },
];

export function serverErrorsToFields(message: string): UserFormErrors {
  const errors: UserFormErrors = {};
  const whole = message.toLowerCase();
  // "Doctor staff members require department, designation." is one sentence
  // naming several fields; each of them gets the sentence.
  if (whole.startsWith('doctor staff members require')) {
    for (const matcher of FIELD_MATCHERS) {
      if (matcher.patterns.some((pattern) => whole.includes(pattern))) {
        errors[matcher.field] ??= message;
      }
    }
    return errors;
  }
  const parts = message
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  for (const part of parts) {
    const lowered = part.toLowerCase();
    for (const matcher of FIELD_MATCHERS) {
      if (matcher.patterns.some((pattern) => lowered.includes(pattern))) {
        errors[matcher.field] ??= part;
        // One part is about one field: "primary branch" must not also land
        // on branchIds.
        break;
      }
    }
  }
  return errors;
}

/** A display name from a list row: profile name, or the email. */
export function userDisplayName(row: {
  email: string;
  profile?: { firstName?: string | null; lastName?: string | null } | null;
}): string {
  return (
    [row.profile?.firstName, row.profile?.lastName].filter(Boolean).join(' ').trim() || row.email
  );
}
