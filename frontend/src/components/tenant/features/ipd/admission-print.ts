import type { AdmissionResponseDto } from "@/services/ipd-admissions.service";

export type AdmissionPrintTarget = "slip" | "wristband";

/**
 * What the wristband's QR code carries: the admission number and UHID, which
 * are enough to pull the record up at a scanner. The patient's name is already
 * printed beside it and has no reason to be in the code as well.
 */
export function admissionQrPayload(
  admission: Pick<AdmissionResponseDto, "admissionNumber" | "patientUhid">,
): string {
  return admission.patientUhid
    ? `${admission.admissionNumber}|UHID:${admission.patientUhid}`
    : admission.admissionNumber;
}

export function formatPrintDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatPrintDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/** "45 Y / Male", or whichever half the record actually has. */
export function formatAgeGender(
  age: number | null | undefined,
  gender: string | null | undefined,
): string {
  const parts = [age != null ? `${age} Y` : null, gender || null].filter(Boolean);
  return parts.length ? parts.join(" / ") : "—";
}

/** The general consent the signer puts their name to on the admission slip. */
export function generalConsentText(clinicName: string | null): string {
  const hospital = clinicName || "this hospital";
  return (
    `I hereby consent to the admission of the above-named patient to ${hospital} ` +
    "and to such routine investigations, nursing care, medication and medical " +
    "treatment as the treating doctors consider necessary. The nature of the " +
    "illness, the proposed line of treatment and the expected charges have been " +
    "explained to me in a language I understand. I understand that separate " +
    "written consent will be taken for any surgery, procedure, anaesthesia or " +
    "blood transfusion, and I agree to abide by the rules of the hospital."
  );
}
