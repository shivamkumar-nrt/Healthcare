import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: clicking a family member (and other patient links) opened the
// full patient page. A patient's record opens in the modal, over the current
// screen; "Open full page", breadcrumbs and deep links still route.
test("patient links open the record modal, not the page", () => {
  const cases: [string, RegExp][] = [
    ["./journey/PatientJourneyPage.tsx", /onOpenRelation=\{\(relationId\) => openPatientDetail\(relationId\)\}/],
    ["./CreatePatientPage.tsx", /openPatientDetail\(member\.id, member\.fullName\);/],
    ["../lab/ViewLabOrderPage.tsx", /openPatientDetail\(order\.patientId, order\.patientName\)/],
    ["../consultations/ViewConsultationPage.tsx", /openPatientDetail\(\s*consultation\.patientId,\s*consultation\.patientName,?\s*\)/],
    ["../consultations/StartConsultationPage.tsx", /openPatientDetail\(\s*consultation\.patientId,\s*consultation\.patientName,?\s*\)/],
    ["../../dashboard/shell/PatientQuickSidebar.tsx", /openPatientDetail\(patientId\);/],
  ];
  for (const [file, pattern] of cases) {
    const source = read(file);
    assert.match(source, pattern, file);
    assert.doesNotMatch(source, /navigateTo\(`\/patients\/(all-patients\/)?\$\{[^}]+\}`\)/, file);
    assert.doesNotMatch(source, /go\(`\/patients\/\$\{relationId\}`\)/, file);
  }
});

// 27-10-2026: the full page shows the record exactly as the modal does - the
// same component, and now the same width.
test("the full patient page renders the modal's record at the modal's width", () => {
  const route = read("../../../../app/(tenant)/tenant/(dashboard)/patients/all-patients/[id]/page.tsx");
  assert.match(route, /return <PatientJourneyPage \/>;/);
  const modal = read("./PatientDetailModal.tsx");
  assert.match(modal, /<PatientJourneyPage\s+patientId=\{patientId\}\s+variant="modal"/);
  const journey = read("./journey/PatientJourneyPage.tsx");
  assert.match(journey, /page: "max-w-\[1560px\]",\s+modal: "max-w-\[1560px\]",/);
});
