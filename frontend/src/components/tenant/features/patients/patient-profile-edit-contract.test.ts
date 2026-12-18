import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Editing a patient from their profile (user request, 05-11-2026).
 *
 * OPD reception opens a patient card, then View Profile, and found a wrong
 * phone number or address with no way to fix it there. The profile now
 * carries an Edit button that opens the shared intake form over it, and
 * refreshes itself once the form saves.
 */

const dir = import.meta.dirname;
const read = (relative: string) =>
  fs.readFileSync(path.join(dir, relative), "utf8");

const PROFILE = read("PatientProfileModal.tsx");
const DETAIL_CONTEXT = read("patient-detail-modal-context.tsx");
const PROVIDERS = fs.readFileSync(
  path.join(
    dir,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(dashboard)",
    "TenantDashboardClientProviders.tsx",
  ),
  "utf8",
);

test("the profile offers Edit, only to staff who may edit patients", () => {
  assert.match(PROFILE, /useCanManagePatients\(\)/);
  assert.match(PROFILE, /usePatientFormModal\(\)/);
  // Hidden rather than refused on save — a doctor reads, reception edits.
  assert.match(PROFILE, /canEdit\s*\?/);
  assert.match(PROFILE, />\s*Edit\s*</);
});

test("Edit opens the shared form for this patient and refreshes the profile", () => {
  assert.match(
    PROFILE,
    /openPatientForm\(\{\s*patientId,\s*onSaved:[^}]*setReloadToken/s,
  );
  // The fetch reruns when the token moves, so the saved values show.
  assert.match(PROFILE, /\[open, patientId, reloadToken\]/);
});

test("the record dialog renders inside the intake form provider", () => {
  // The profile is drawn inside the record dialog; for its Edit button to
  // reach the form, the record must be mounted under PatientFormModalProvider
  // even though the form's own page needs the record provider above it.
  const providerBody = DETAIL_CONTEXT.slice(
    DETAIL_CONTEXT.indexOf("export function PatientDetailModalProvider"),
    DETAIL_CONTEXT.indexOf("export function PatientDetailModalHost"),
  );
  assert.doesNotMatch(providerBody, /<PatientDetailModal\b/);
  assert.match(DETAIL_CONTEXT, /export function PatientDetailModalHost/);
  const formOpen = PROVIDERS.indexOf("<PatientFormModalProvider>");
  const host = PROVIDERS.indexOf("<PatientDetailModalHost");
  const formClose = PROVIDERS.indexOf("</PatientFormModalProvider>");
  assert.ok(formOpen >= 0 && host > formOpen && host < formClose);
});
