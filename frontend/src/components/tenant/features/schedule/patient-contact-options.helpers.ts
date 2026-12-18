/**
 * The ways the day's list Message icon offers to reach a patient
 * (19-11-2026): WhatsApp, Email and Call, each built from what is on file and
 * switched off with a reason when the detail is missing.
 */

import { buildWhatsAppShareHref } from "@/lib/phone-format";

import { buildScheduleContactActionHref } from "./ScheduleCalendarContactActions.helpers";

export type PatientContactChannel = "whatsapp" | "email" | "call";

export interface PatientContactOption {
  channel: PatientContactChannel;
  label: string;
  /** The number or address shown under the label, as stored. */
  value: string;
  /** `https://wa.me/…`, `mailto:…` or `tel:…`; null when unusable. */
  href: string | null;
  /** Why the option is switched off; null when it is usable. */
  unavailable: string | null;
}

export interface PatientContactDetails {
  phone: string | null | undefined;
  email: string | null | undefined;
}

export function buildPatientContactOptions(
  contact: PatientContactDetails,
): PatientContactOption[] {
  const phone = (contact.phone ?? "").trim();
  const email = (contact.email ?? "").trim();

  const whatsappHref = buildWhatsAppShareHref(phone);
  const emailHref = buildScheduleContactActionHref("email", email);
  const callHref = buildScheduleContactActionHref("call", phone);

  return [
    {
      channel: "whatsapp",
      label: "WhatsApp",
      value: phone,
      href: whatsappHref,
      unavailable: whatsappHref ? null : "No WhatsApp number on file",
    },
    {
      channel: "email",
      label: "Email",
      value: email,
      href: emailHref,
      unavailable: emailHref ? null : "No email on file",
    },
    {
      channel: "call",
      label: "Call",
      value: phone,
      href: callHref,
      unavailable: callHref ? null : "No phone number on file",
    },
  ];
}

/** The icon is worth enabling when at least one way to reach them exists. */
export function hasAnyPatientContact(contact: PatientContactDetails): boolean {
  return buildPatientContactOptions(contact).some((option) => option.href);
}
