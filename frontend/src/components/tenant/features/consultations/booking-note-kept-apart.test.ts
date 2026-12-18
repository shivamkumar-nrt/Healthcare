import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { appointmentChiefComplaint } from "./consultation-records.helpers.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: a patient's booking note showed under Chief Complaint as booked
// and, once the doctor edited the Comments, under Clinical Notes as edited.
// The booking note, Comments, Chief Complaint and Clinical Notes are separate.

test("online bookings keep the patient's note out of the reason", () => {
  for (const page of [
    "../patient-portal/PatientBookPage.tsx",
    "../clinic-frontend/BookAppointmentPage.tsx",
  ]) {
    const source = read(page);
    assert.doesNotMatch(source, /reason:\s*doctorMessage \|\|/);
    assert.match(source, /reason: `\$\{[^`]+\} booking`,/);
    assert.match(source, /notes: doctorMessage \|\| undefined,/);
  }
});

test("the booking label is not a chief complaint; a typed reason is", () => {
  assert.equal(appointmentChiefComplaint({ reason: "New Consultation booking" }), "");
  assert.equal(appointmentChiefComplaint({ reason: "  " }), "");
  assert.equal(appointmentChiefComplaint({ reason: null }), "");
  assert.equal(appointmentChiefComplaint({ reason: "Rash on hands" }), "Rash on hands");
});

test("clinical notes start empty, with the Comments shown on their own", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /const \[clinicalNotes, setClinicalNotes\] = useState\(""\);/);
  assert.match(page, /setClinicalNotes\(hydratedState\.clinicalNotes\);/);
  assert.doesNotMatch(page, /consultation\.notes \|\|/);
  assert.match(page, /Appointment comments/);
  assert.match(page, /\{appointmentComments\}/);
});

// 27-10-2026: the consultation's lab order shows Lab Instructions only; it
// had a Clinical Notes box filled from the consultation's notes.
test("the consultation lab order has no Clinical Notes box and copies no notes", () => {
  const panel = read("./ConsultationLabOrderPanel.tsx");
  assert.doesNotMatch(panel, />Clinical Notes</);
  assert.doesNotMatch(panel, /register\("clinicalNotes"\)/);
  assert.match(panel, />Lab Instructions</);
  const page = read("./StartConsultationPage.tsx");
  assert.doesNotMatch(page, /createEmptyConsultationLabOrderDraft\(\{\s*clinicalNotes/);
  assert.doesNotMatch(page, /clinicalNotes: current\?\.clinicalNotes \|\| draft\.clinicalNotes/);
});
