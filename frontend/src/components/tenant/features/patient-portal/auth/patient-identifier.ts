/**
 * A patient signs in with the mobile number the clinic registered, or an
 * email. Registration at the desk requires a mobile and leaves email
 * optional, so the mobile number is the identifier every patient has.
 */

export type PatientIdentifier =
  { kind: "email"; value: string } | { kind: "mobile"; value: string };

export const PATIENT_IDENTIFIER_ERROR =
  "Enter a valid 10-digit mobile number or an email address";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The 10-digit Indian mobile number in what was typed, or null. */
export function toIndianMobile(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  let mobile = digits;
  if (digits.length === 12 && digits.startsWith("91")) {
    mobile = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    mobile = digits.slice(1);
  }
  return /^[6-9]\d{9}$/.test(mobile) ? mobile : null;
}

export function parsePatientIdentifier(
  raw: string | null | undefined,
): PatientIdentifier | null {
  const value = (raw ?? "").trim();
  if (!value) {
    return null;
  }
  if (value.includes("@")) {
    return EMAIL_PATTERN.test(value)
      ? { kind: "email", value: value.toLowerCase() }
      : null;
  }
  const mobile = toIndianMobile(value);
  return mobile ? { kind: "mobile", value: mobile } : null;
}

/** Where the code went, in words the patient can act on. */
export function describeCodeDelivery(input: {
  identifier: PatientIdentifier;
  deliveredVia?: string | null;
  maskedPhone?: string | null;
}): string {
  if (input.identifier.kind === "email") {
    // The server answers the same for every address, so neither does this
    // claim a code went out to one that may have no account.
    return `If ${input.identifier.value} belongs to a patient account, a verification code is on its way. Check your inbox and spam folder.`;
  }
  const phone = input.maskedPhone || "your mobile number";
  switch (input.deliveredVia) {
    case "sms":
      return `Verification code sent by SMS to ${phone}`;
    case "whatsapp":
      return `Verification code sent on WhatsApp to ${phone}`;
    case "email":
      return "Your clinic has not set up SMS yet, so we emailed the code to the address on your record.";
    case "default_code":
      return "SMS is not set up for your clinic yet. Enter the default verification code to continue.";
    case "dev_log":
      return `Code issued for ${phone} (development: shown in the server log)`;
    default:
      return `If ${phone} is registered with a clinic, a verification code is on its way.`;
  }
}

export interface PatientPhoneProfile {
  patientId: string;
  fullName: string;
  patientNumber: string | null;
  relation: string | null;
  hasPassword: boolean;
}

/**
 * The profiles a verified number can act for: on first-time setup only the
 * ones without a password yet; on a reset, anyone on the number.
 */
export function selectableProfiles(
  profiles: readonly PatientPhoneProfile[],
  purpose: "password_setup" | "password_reset",
): PatientPhoneProfile[] {
  return purpose === "password_setup"
    ? profiles.filter((profile) => !profile.hasPassword)
    : [...profiles];
}

/** The one profile to use without asking, or null when the patient must pick. */
export function profileToUseAutomatically(
  profiles: readonly PatientPhoneProfile[],
  purpose: "password_setup" | "password_reset",
): string | null {
  const choices = selectableProfiles(profiles, purpose);
  return choices.length === 1 ? choices[0].patientId : null;
}
