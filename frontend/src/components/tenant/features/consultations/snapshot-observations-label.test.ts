import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: the snapshot's "Important Notes" is the Observations section's
// note, so it carries that name; the "Patient Journey" heading above the Full
// Patient Data card is gone.
test("the snapshot names the note Observations, without the journey heading", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.doesNotMatch(page, /Important Notes/);
  assert.match(page, />\s*Observations\s*<\/p>/);
  assert.doesNotMatch(page, />\s*Patient Journey\s*<\/h4>/);
  assert.doesNotMatch(page, /billing history for this patient\./);
  assert.match(page, /Full Patient Data/);
});

// 27-10-2026: a past prescription's Advice is its General Instructions; its
// notes and follow-up are not shown in the history.
test("prescription history shows General Instructions as Advice, no notes or follow-up", () => {
  const card = read("./components/PrescriptionHistory.tsx");
  assert.match(card, /const advice = prescription\.generalInstructions\?\.trim\(\) \?\? "";/);
  assert.match(card, />Advice<\/p>/);
  assert.doesNotMatch(card, />Notes<\/p>/);
  assert.doesNotMatch(card, />Follow-up<\/p>/);
  assert.doesNotMatch(card, /extractPrescriptionNotes/);
  const api = read("../../../../../../backend/src/modules-tenant/appointments/appointments.mapper.ts");
  assert.match(api, /generalInstructions: prescription\.generalInstructions\?\.trim\(\) \|\| null,/);
});

// 27-10-2026: Lab Reports shows the doctor's Lab Instructions and the lab's
// Lab Observations (were "Clinical notes" and "Lab notes").
test("lab reports show Lab Instructions and Lab Observations", () => {
  const tab = read("./components/LabReportsHistory.tsx");
  assert.match(tab, />Lab Instructions</);
  assert.match(tab, />Lab Observations</);
  assert.doesNotMatch(tab, />Clinical notes</);
  assert.doesNotMatch(tab, />Lab notes</);
  const api = read("../../../../../../backend/src/modules-tenant/appointments/appointments.mapper.ts");
  assert.match(api, /labInstructions: order\.notes\?\.trim\(\) \|\| null,/);
  assert.match(api, /labObservations: order\.labObservations\?\.trim\(\) \|\| null,/);
});

// 27-10-2026: Procedures shows this visit and past visits, never future ones.
test("procedures show this visit and past visits only", async () => {
  const { isOnOrBeforeToday } = await import("./procedure-invoice-history.helpers.ts");
  assert.equal(isOnOrBeforeToday("2026-10-27", "2026-10-27"), true);
  assert.equal(isOnOrBeforeToday("2026-10-20T10:00:00Z", "2026-10-27"), true);
  assert.equal(isOnOrBeforeToday("2026-11-03", "2026-10-27"), false);
  assert.equal(isOnOrBeforeToday(null, "2026-10-27"), false);

  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /label="This visit"/);
  assert.match(page, />\s*Past visits\s*</);
  assert.match(page, /isOnOrBeforeToday\(note\.consultationDate\)/);
  assert.match(page, /isOnOrBeforeToday\(item\.scheduledDate\)/);
  assert.doesNotMatch(page, /Noted this visit/);
});

// 27-10-2026: Invoices lists only those up to the consultation's date.
test("invoices stop at the consultation's date", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /isOnOrBeforeToday\(item\.invoiceDate, consultationDate\)/);
  assert.match(page, /consultationDate=\{consultation\.date\}/);
  assert.match(page, /No invoices up to this consultation&apos;s date\./);
});

// 27-10-2026: Lab Reports reads "This visit" then "Past lab tests", nothing later.
test("lab reports split into this visit and past lab tests", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /heading\("This visit"\)/);
  assert.match(page, /heading\("Past lab tests"\)/);
  assert.match(page, /order\.consultationId === consultationId/);
  assert.match(page, /isOnOrBeforeToday\(order\.orderDate, consultationDate\)/);
  assert.match(page, /consultationId=\{consultation\.id\}/);
});

// 27-10-2026: Prescriptions, Notes and AI Summary read "This visit" then
// past visits, up to the consultation's date.
test("prescriptions, notes and AI summary split into this visit and past visits", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /rx\.appointmentId === consultationId/);
  assert.match(page, /isOnOrBeforeToday\(rx\.visitDate, consultationDate\)/);
  assert.match(page, /currentVisitNote=\{currentVisitNote\}/);
  assert.match(page, /thisVisit=\{thisVisitSummary\}/);
  assert.match(page, /consultationDate=\{consultation\.date\}\s+thisVisit=/);

  const notes = read("./components/PatientNotesHistory.tsx");
  assert.match(notes, /<TabHeading label="This visit" \/>/);
  assert.match(notes, /<TabHeading label="Past visits" \/>/);
  assert.match(notes, /note\.appointmentDate\.slice\(0, 10\) <= upTo/);

  const panel = read("./components/ClinicalSummaryPanel.tsx");
  assert.match(panel, /<TabHeading label="This visit" \/>/);
  assert.match(panel, /<TabHeading label="Past visits" \/>/);
  assert.match(panel, /rx\.appointmentId !== consultationId && upTo\(rx\.visitDate\)/);
  assert.match(panel, /order\.consultationId !== consultationId && upTo\(order\.orderDate\)/);
});

// 27-10-2026: the snapshot shows the follow-up set on this visit, under Next
// Booking, only when one is set.
test("snapshot shows this visit's follow-up only when set", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /\{followUpDate \? \(\s*<div className="flex items-center justify-between">\s*<span className="text-xs text-gray-500 dark:text-zinc-400">\s*Follow-Up/);
  assert.match(page, /formatPatientSidebarDate\(followUpDate\)/);
});

// 27-10-2026: Full Patient Data has no description line, and its tabs are
// tinted with the open one solid.
test("full patient data tabs are coloured, without the description line", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.doesNotMatch(page, /procedures, and invoices\./);
  assert.match(page, /grid h-auto w-full grid-cols-3 gap-1 bg-\[color-mix\(in_srgb,var\(--brand-primary\)_12%,transparent\)\]/);
  assert.match(page, /data-\[state=active\]:bg-\[var\(--brand-primary\)\] data-\[state=active\]:text-white/);
});

// 27-10-2026: the AI Summary card comes first in its tab.
test("the AI summary card sits above the clinical summary", () => {
  const panel = read("./components/ClinicalSummaryPanel.tsx");
  const aiCard = panel.indexOf("border-indigo-200 bg-indigo-50/50");
  const clinicalCard = panel.search(/>\s*Clinical Summary\s*</);
  assert.ok(aiCard > 0 && clinicalCard > 0 && aiCard < clinicalCard);
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /grid h-auto w-full grid-cols-3 gap-1/);
});
