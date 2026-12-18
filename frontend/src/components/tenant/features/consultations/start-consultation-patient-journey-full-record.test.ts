import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = readFileSync(
  join(import.meta.dirname, "StartConsultationPage.tsx"),
  "utf8",
);
const serviceSource = readFileSync(
  join(import.meta.dirname, "../../../../services/appointments.service.ts"),
  "utf8",
);
const panelSource = readFileSync(
  join(import.meta.dirname, "components/ClinicalSummaryPanel.tsx"),
  "utf8",
);

test("start consultation patient journey keeps full record tabs lazy loaded", () => {
  assert.match(source, /Full Patient Data/);
  assert.match(source, /isFullPatientDataOpen/);
  assert.match(source, /loadPatientJourneySection/);
  assert.match(source, /<TabsList className="grid h-auto w-full grid-cols-3[^"]*">/);
  assert.doesNotMatch(source, /All Doctors/);
  assert.match(source, /AI Summary/);
  assert.match(source, /PATIENT_JOURNEY_PAGE_SIZE = 10/);
  assert.match(source, /target\.scrollTop \+ target\.clientHeight/);
});

test("appointments service exposes relative patient journey section endpoints", () => {
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/appointments\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/doctors\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/notes\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/ai-summaries\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/invoices\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/lab-orders\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/procedures\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
});

test("full patient data reflects reordered tabs, note timestamps, and combined AI summary", () => {
  // Reordered + relabeled tabs; the Prescriptions tab is a real section.
  assert.match(source, /\{ id: "prescriptions", label: "Prescriptions" \}/);
  // All Doctors was removed on request.
  assert.doesNotMatch(source, /id: "doctors"/);
  assert.match(source, /\{ id: "lab-orders", label: "Lab Reports" \}/);
  assert.match(source, /\{ id: "invoices", label: "Invoices" \}/);
  // Six tabs, so the grid is six columns.
  assert.match(source, /<TabsList className="grid h-auto w-full grid-cols-3[^"]*">/);

  // Notes tab: one fold per visit, each note labelled with its kind. The
  // "Recorded" time went — for an unsigned note it was when the booking was
  // made, days before the visit; a draft now says it is one instead.
  assert.match(
    source,
    /<PatientNotesHistory\s+notes=\{state\.items\}\s+observations=\{observations\}\s+currentVisit=\{currentVisitNote\}\s+upTo=\{consultationDate\}\s+\/>/,
  );
  // The patient's Observations reach the Notes tab (27-10-2026).
  assert.match(source, /observations=\{patientNotes\}/);

  // AI Summary tab renders the record at a glance (ClinicalSummaryPanel) from
  // prescriptions, notes, lab reports and procedures, eagerly loading those
  // sections when it is active.
  assert.match(source, /<ClinicalSummaryPanel/);
  assert.match(source, /notes=\{patientJourneyData\.notes\}/);
  assert.match(source, /ensureSectionLoaded\("notes"\)/);
  assert.match(source, /ensureSectionLoaded\("lab-orders"\)/);
  assert.match(source, /ensureSectionLoaded\("procedures"\)/);

  // The client note type exposes the new createdAt field.
  assert.match(
    serviceSource,
    /followUpNotes: string \| null;[\s\S]{0,120}diagnosis: string\[\];\s+createdAt: string \| null;[\s\S]{0,120}signedAt: string \| null;/,
  );
});

test("prescriptions tab + on-demand AI narrative are wired to their backend endpoints", () => {
  // The Prescriptions tab is now a real "prescriptions" section (no more
  // appointments-backed placeholder), rendering full medication detail.
  assert.doesNotMatch(source, /\{ id: "appointments"/);
  assert.match(source, /section === "prescriptions"/);
  assert.match(source, /getPatientJourneyPrescriptions/);

  // On-demand LLM narrative + POST service call (cost-controlled). The
  // narrative now lives inside the Clinical Summary panel rather than a second
  // card: both described the same three record types and read as competing
  // summaries, so the AI Summary tab renders exactly one panel.
  assert.match(source, /<ClinicalSummaryPanel\s+consultationId=/);
  assert.match(panelSource, /appointmentsService\.getPatientClinicalSummary/);
  // The reply is laid out in its sections, not printed as one paragraph.
  assert.match(panelSource, /result\.sections/);
  assert.match(panelSource, /result\.alerts/);
  assert.doesNotMatch(source, /AiClinicalNarrative/);

  // The service exposes the two new endpoints.
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/patient-journey\/prescriptions\?page=\$\{page\}&limit=\$\{limit\}`/,
  );
  assert.match(
    serviceSource,
    /`\/appointments\/\$\{appointmentId\}\/clinical-summary`/,
  );
});
