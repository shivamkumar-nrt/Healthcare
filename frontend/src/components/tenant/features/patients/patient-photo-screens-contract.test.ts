import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * QA 04-12 (#237, #246, #252): the patient list showed the patient's photo,
 * but the header Patients panel, the patient quick view, the Procedure Record
 * header and the Follow-up list drew initials only. Every one of them now puts
 * the stored photo over the initials the same way the list does.
 */

const features = path.join(import.meta.dirname, "..");
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(features, ...parts), "utf8");

test("header Patients panel shows the patient photo", () => {
  const source = read("..", "dashboard", "shell", "PatientQuickSidebar.tsx");
  assert.match(source, /<AvatarImage[\s\S]*?src=\{patient\.avatarUrl\}/);
});

test("patient quick view shows the patient photo", () => {
  const source = read("patients", "components", "QuickViewPatient.tsx");
  assert.match(source, /<AvatarImage[\s\S]*?src=\{patient\.avatarUrl\}/);
});

test("Procedure Record patient bar shows the journey header photo", () => {
  const source = read("procedures", "ProcedureRecordWizard.tsx");
  assert.match(source, /src=\{normalizeAssetUrl\(header\.avatar\)\}/);
});

test("Follow-up list shows the photo the API returns", () => {
  const source = read("consultations", "FollowUpManagementPage.tsx");
  assert.match(source, /normalizeAssetUrl\(followUp\.patientAvatarUrl\)/);
  assert.match(source, /<AvatarImage[\s\S]*?src=\{avatarUrl\}/);
});
