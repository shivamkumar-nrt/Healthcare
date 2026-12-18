import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const sidebarPath = path.join(import.meta.dirname, "PatientQuickSidebar.tsx");
const layoutPath = path.join(import.meta.dirname, "TenantDashboardLayout.tsx");

test("patient quick sidebar uses live patient data and recent-first sorting", () => {
  const source = fs.readFileSync(sidebarPath, "utf8");

  assert.match(source, /getPatients\(/);
  assert.match(source, /field:\s*"lastVisit"/);
  assert.match(source, /direction:\s*"DESC"/);
  assert.doesNotMatch(source, /data\/patients/);
  assert.doesNotMatch(source, /\bmockPatients\b/);
});

test("patient quick sidebar exposes patient-context actions without PHI query params", () => {
  const source = fs.readFileSync(sidebarPath, "utf8");

  // "Appointments" opens the OPD calendar; "Book appointment" opens the
  // Reception Booking wizard with this patient loaded, not the create page.
  assert.match(source, /handleNavigate\("\/opd\/appointments"\)/);
  assert.doesNotMatch(source, /\/opd\/appointments\/create/);
  assert.match(source, /<ReceptionBookingWizard/);
  assert.match(source, /patient: bookingPatient/);
  // The action schedules a *new* procedure for this patient, so it targets
  // `/procedures/schedule/new` rather than the bare list route it used to.
  assert.match(source, /\/procedures\/schedule\/new\?\$\{query\}/);
  assert.match(source, /appointmentsService\.getConsultationsList\(/);
  assert.match(
    source,
    /\/opd\/consultations\/\$\{latestConsultation\.id\}\/start/,
  );
  assert.match(source, /Go to EMR/);
  assert.doesNotMatch(source, /\?tab=documents/);
  assert.doesNotMatch(source, /patientName=/);
  assert.doesNotMatch(source, /patientPhone=/);
  assert.doesNotMatch(source, /patientEmail=/);
});

test("tenant navbar wires the patient quick sidebar beside bookmarks", () => {
  const source = fs.readFileSync(layoutPath, "utf8");

  assert.match(source, /PatientQuickSidebar/);
  assert.match(source, /isPatientQuickOpen/);
  assert.match(source, /Open patient quick list/);
  assert.match(source, /UserRound/);
});

test("tenant navbar offers the OPD appointment calendar beside Patients", () => {
  const source = fs.readFileSync(layoutPath, "utf8");

  const patients = source.indexOf('aria-label="Open patient quick list"');
  const calendar = source.indexOf('aria-label="Open OPD appointment calendar"');
  assert.ok(patients > 0 && calendar > patients, "calendar icon must follow Patients");
  assert.match(source, /navigate\("\/opd\/appointments"\)/);
  // Shown only to roles that can open the calendar, by the tab rule.
  assert.match(
    source,
    /canAccessTenantPath\(\s*access,\s*"\/opd\/appointments",/,
  );
});

// QA (04-11-2026): closing the sidebar and opening it again showed the last
// search ("nayan") and its one result instead of the full recent list.
test("patient quick sidebar clears its search when it closes", () => {
  const source = fs.readFileSync(sidebarPath, "utf8");

  assert.match(
    source,
    /if \(isOpen\) return;\s*setSearch\(""\);\s*setDebouncedSearch\(""\);\s*setPage\(1\);/,
  );
});
