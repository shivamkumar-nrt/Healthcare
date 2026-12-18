import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const consultationsDir = import.meta.dirname;

function readConsultationFile(fileName: string) {
  return fs.readFileSync(path.join(consultationsDir, fileName), "utf8");
}

test("vitals modal has no hardcoded previous vitals dependency", () => {
  const source = readConsultationFile("components/VitalsEntryModal.tsx");

  assert.doesNotMatch(source, /mockPreviousVitals/);
  assert.match(source, /previousVitals\?: PreviousVitalsRecord \| null/);
});

test("consultation summary has no static prescription or lab-order mock data", () => {
  const source = readConsultationFile("ConsultationSummaryPage.tsx");

  assert.doesNotMatch(source, /mockPrescriptions|mockLabOrders/);
  assert.match(source, /appointmentsService\.getAppointmentPrescription/);
  assert.match(source, /labService\.listOrders/);
  assert.match(source, /settingsService\.getGeneralSettings/);
});

test("quick prescribe visible actions use real document APIs", () => {
  const source = readConsultationFile("QuickPrescribePage.tsx");

  assert.doesNotMatch(source, /extraSessionConsultations/);
  assert.doesNotMatch(
    source,
    /onClick=\{\(\) => toast\.success\("Printing AI report/,
  );
  assert.doesNotMatch(
    source,
    /onClick=\{\(\) => toast\.success\("Sent to patient/,
  );
  assert.match(source, /getAppointmentPrescriptionPdfUrl/);
  assert.match(source, /sendAppointmentPrescription/);
});

test("consultation list export is service backed instead of toast-only", () => {
  const source = readConsultationFile("ConsultationsListPage.tsx");

  assert.doesNotMatch(source, /Export started/);
  assert.match(source, /downloadConsultationsExport/);
});

test("queue exposes only a modal-backed AI intake action alongside vitals", () => {
  const queueSource = readConsultationFile("ConsultationQueuePage.tsx");
  const modalSource = readConsultationFile(
    "components/AiPrePrescriptionIntakeModal.tsx",
  );

  assert.match(queueSource, /AiPrePrescriptionIntakeModal/);
  assert.match(queueSource, /onRecordAiIntake/);
  assert.match(queueSource, /AI Intake/);
  assert.match(modalSource, /useAiPrescriptionSession\(appointmentId, \{/);
  assert.match(
    modalSource,
    /processAudio: appointmentsService\.processAiIntakeAudio/,
  );
});

test("start consultation keeps AI prescription first and hydrates full AI draft", () => {
  const source = readConsultationFile("StartConsultationPage.tsx");

  assert.match(source, /extractStartConsultationDraftFromAiState/);
  assert.match(source, /isPrescriptionDetailLoading/);
  assert.match(source, /PrescriptionComposerSkeleton/);
  assert.match(source, /setPrescriptionComposerMode\("ai"\)/);
  assert.match(source, /className="flex flex-col gap-3"/);
  // Section order is no longer pinned in CSS. It became clinic-configurable —
  // `CONSULTATION_SECTION_DEFINITIONS` carries an `order`, and the sections are
  // drag-reorderable — so asserting a hardcoded `order-first` would now be
  // asserting against the feature. What still matters is that the AI composer
  // is reachable and hydrates, which the assertions around this one cover.
  assert.match(source, /CONSULTATION_SECTION_DEFINITIONS|sectionOrder/);
  assert.match(source, /setChiefComplaint/);
  assert.match(source, /setSymptoms/);
  assert.match(source, /setAllergies/);
  assert.match(source, /setDiagnoses/);
  assert.match(source, /setLabOrderDraft/);
  assert.match(source, /setLinkedProcedures/);
  assert.match(source, /setFollowUpDate/);
});
