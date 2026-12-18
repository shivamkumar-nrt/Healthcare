import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildPreviousLabTests } from "./consultation-lab-orders.helpers.ts";
import { derivePreviousVitalsFromHistory } from "./opd-live-data.helpers.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: a consultation shows only its own record, never another
// consultation's - even the same patient's.

test("the consultation view lists no other visit's diagnoses, medicines or carried-forward sittings", () => {
  const view = read("./ViewConsultationPage.tsx");
  assert.doesNotMatch(view, /timelineDiagnosis|timelineMedications/);
  assert.doesNotMatch(view, /label="Past Diagnoses"/);
  assert.doesNotMatch(view, /appointmentsService\.getCarriedForwardProcedures\(consultationId\)/);
});

test("the workspace's uploaded prescriptions are this consultation's only", () => {
  const page = read("./StartConsultationPage.tsx");
  assert.match(page, /document\.appointmentId === consultation\.id/);
  assert.match(page, /Uploaded prescriptions \(\{thisVisitExternalPrescriptions\.length\}\)/);
});

test("a lab test's previous run is never one after this consultation", () => {
  const order = (id: string, orderDate: string) =>
    ({ id, orderDate, status: "Delivered", tests: [{ testId: "CBC", testName: "CBC", results: [] }] }) as never;
  const previous = buildPreviousLabTests(
    [order("LAB-LATER", "2026-11-03"), order("LAB-EARLIER", "2026-10-20")],
    undefined,
    "2026-10-27",
  );
  assert.equal(previous.get("CBC")?.orderId, "LAB-EARLIER");
});

test("'Fill from Last Visit' never takes a later visit's vitals", () => {
  const visit = (appointmentId: string, appointmentDate: string, bp: string) => ({
    kind: "visit",
    appointmentId,
    appointmentDate,
    vitals: { bp, pulse: null, temp: null, spo2: null, weight: null, height: null, respiratoryRate: null, painScore: null, recordedBy: "" },
  });
  const history = {
    timeline: [visit("later", "2026-11-03", "150/95"), visit("earlier", "2026-10-20", "120/80")],
  } as never;
  assert.equal(derivePreviousVitalsFromHistory(history, "current", "2026-10-27")?.bp, "120/80");
});

test("AI Scribe vitals come from what was said, not the report's assessment", () => {
  const helpers = read("./start-consultation-prescription.helpers.ts");
  assert.match(helpers, /vitals: extractAiVitals\(getRecord\(draft\.vitals\)\),/);
  assert.doesNotMatch(helpers, /fromAssessment/);
});

test("the printed severity is this visit's assessment, never the patient's latest", () => {
  const api = read("../../../../../../backend/src/modules-tenant/appointments/appointments.service.ts");
  assert.match(api, /where: \{ patientId, tenantId, appointmentId \},/);
});

test("a booked follow-up opens on the appointment calendar, not as a consultation", () => {
  const view = read("./ViewConsultationPage.tsx");
  assert.match(view, /`\/opd\/appointments\?date=\$\{encodeURIComponent\(/);
  assert.match(view, /Open in calendar/);
  assert.doesNotMatch(view, /openVisit\(\s*record\.followUpAppointment/);
});

// 27-10-2026: the prescription shows as the medicines table, and there is
// no Prescription Pad page.
test("the record shows the medicines table; no prescription pad", async () => {
  const view = read("./ViewConsultationPage.tsx");
  assert.match(view, /const renderMedicationsTable = \(\) => \(/);
  assert.equal((view.match(/\{renderMedicationsTable\(\)\}/g) ?? []).length, 1);
  assert.doesNotMatch(view, /Open Prescription Pad/);
  assert.doesNotMatch(view, /\/prescriptions`/);
  const { existsSync } = await import("node:fs");
  assert.equal(existsSync(new URL("./PrescriptionPadPage.tsx", import.meta.url)), false);
});

// 27-10-2026: "1" + "Day" means due after 1 day, not "1 visit, every day".
test("the follow-up reads 'After N day(s)', then its date", () => {
  const view = read("./ViewConsultationPage.tsx");
  assert.match(view, /`After \$\{followUpCount\} \$\{followUpUnit\}\$\{followUpCount > 1 \? "s" : ""\}`/);
  assert.doesNotMatch(view, /visit\$\{followUpCount > 1 \? "s" : ""\}, every/);
});

// 27-10-2026: the Consultation Record is one page - every section in order,
// with a jump bar - and lab results read as a flagged table.
test("the consultation record is one page with a jump bar", () => {
  const view = read("./ViewConsultationPage.tsx");
  assert.doesNotMatch(view, /<TabsContent|<TabsList/);
  assert.match(view, /aria-label="Record sections"/);
  const order = [
    'id="booking"',
    'id="visit"',
    'id="findings"',
    'id="vitals"',
    'id="prescription"',
    'id="lab-tests"',
    'id="plan"',
    'id="billing"',
    'id="timeline"',
  ].map((anchor) => view.indexOf(anchor));
  assert.ok(order.every((index) => index > 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(view, /\{LAB_FLAG_LETTER\[flag\]\}/);
  assert.match(view, /<Block label="Lab Instructions">/);
  assert.match(view, /<Block label="Lab Observations">/);
});
