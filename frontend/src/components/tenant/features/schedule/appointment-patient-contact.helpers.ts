/**
 * Saving the patient details the appointment form lets you edit.
 *
 * The booking form shows Patient Name, Phone Number and Email above the doctor
 * and slot, and they are editable whether the patient is new or already on
 * file. For a new patient they were written — they are the record being
 * created. For an existing one they were read, shown, edited, and then
 * **silently dropped**: the save built a `CreateAppointmentPayload`, which
 * carries a `patientId` and no contact fields at all, so the appointment was
 * updated, "Appointment updated successfully" was shown, and the phone number
 * on screen went back to the old one the moment the page was reopened.
 *
 * A form that accepts a change, reports success, and keeps the old value is
 * worse than one that refuses the change, because nobody re-checks a field they
 * were told was saved.
 *
 * The decision of WHAT to send lives here rather than in the page because it is
 * the part worth testing: which fields actually differ, and therefore whether
 * the patient record needs writing at all.
 */

import { normalizePhoneForApi } from "@/lib/phone-format";

/** The three fields the appointment form exposes, as the patient record holds them. */
export interface PatientContactSnapshot {
  fullName: string;
  phone: string;
  email: string;
}

/**
 * The fields to send to `PATCH /patients/:id`, or null when nothing changed.
 *
 * `fullName` rides along on every write because the API requires it, not
 * because it is always the thing that changed.
 *
 * Returning null for "no change" matters for more than tidiness: patient edits
 * need `patient.registration:create`, which a receptionist who may edit
 * bookings does not necessarily hold. Writing only when something actually
 * changed keeps an unchanged booking edit from failing on a permission it never
 * needed.
 */
export function resolvePatientContactChanges(
  current: PatientContactSnapshot,
  edited: PatientContactSnapshot,
): { fullName: string; phone?: string; email?: string } | null {
  const changes: { fullName: string; phone?: string; email?: string } = {
    fullName: edited.fullName.trim(),
  };
  let changed = changes.fullName !== current.fullName.trim();

  /*
   * Compared in the API's own format, not as typed. "+91 74782 34656" and
   * "+917478234656" are the same number, and a display-string comparison would
   * call every save a change — writing to the patient record, and needing the
   * permission to do so, on every appointment edit.
   */
  const currentPhone = normalizePhoneForApi(current.phone);
  const editedPhone = normalizePhoneForApi(edited.phone);
  if (currentPhone !== editedPhone) {
    changes.phone = editedPhone;
    changed = true;
  }

  // Case and surrounding space are not a change: the server lowercases and
  // trims what it stores, so comparing raw would report a difference that
  // writing could never resolve.
  const currentEmail = current.email.trim().toLowerCase();
  const editedEmail = edited.email.trim().toLowerCase();
  if (currentEmail !== editedEmail) {
    changes.email = edited.email.trim();
    changed = true;
  }

  return changed ? changes : null;
}

/**
 * What to tell the desk when the patient's contact details could not be saved.
 *
 * The whole save stops at that point: the appointment is not written, no
 * success is reported and the form stays open with the new value still in it.
 * It used to carry on — save the appointment, show "Appointment updated
 * successfully" and leave the page — with this message as a warning underneath
 * that vanished with the navigation. So a phone number the server refused (one
 * already on another patient's record, say) was reported as saved, and the old
 * number came back on the next view.
 *
 * Worded without "date", "time", "slot", "doctor" or "payment": the form files a
 * server message under the first field whose name it contains, and this one
 * must land on the contact field its reason names.
 */
export function describePatientContactFailure(reason?: string): string {
  return reason
    ? `Nothing was saved — the patient's contact details could not be changed: ${reason}`
    : "Nothing was saved — the patient's contact details could not be changed.";
}
