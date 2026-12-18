import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  EMPTY_FAMILY_DECISION,
  FAMILY_RELATIONS,
  familyDecisionError,
} from "./family-on-number.helpers.ts";

const member = {
  id: "patient-1",
  patientNumber: "002624",
  fullName: "Aditya Chopra",
  age: 29,
  gender: "Male",
  familyRelation: "Self",
};

test("a new number needs no family decision", () => {
  assert.equal(familyDecisionError([], EMPTY_FAMILY_DECISION), null);
});

test("a number in use needs the existing patient picked or a new member added", () => {
  assert.match(
    familyDecisionError([member], EMPTY_FAMILY_DECISION) ?? "",
    /already registered/,
  );
  assert.match(
    familyDecisionError([member], {
      registerAsFamilyMember: true,
      familyRelation: "",
    }) ?? "",
    /related/,
  );
  assert.equal(
    familyDecisionError([member], {
      registerAsFamilyMember: true,
      familyRelation: "Spouse",
    }),
    null,
  );
});

test("relations match the API's list", () => {
  assert.deepEqual(
    [...FAMILY_RELATIONS],
    ["Self", "Spouse", "Child", "Parent", "Sibling", "Grandparent", "Grandchild", "Other"],
  );
});

// Every screen that registers a patient offers the family on the number and
// sends the explicit choice; none can fall back to overwriting a record.
test("every registration screen offers the family on the number", () => {
  const features = path.join(import.meta.dirname, "..");
  for (const file of [
    "booking/reception/QuickAddPatientDialog.tsx",
    "patients/CreatePatientPage.tsx",
    "schedule/AppointmentBookingForm.tsx",
  ]) {
    const source = fs.readFileSync(path.join(features, file), "utf8");
    assert.match(source, /useFamilyOnNumber\(/, file);
    assert.match(source, /<FamilyOnNumberPanel/, file);
    assert.match(source, /familyDecisionError\(/, file);
    assert.match(source, /registerAsFamilyMember: true/, file);
  }
  for (const file of [
    "schedule/CreateAppointmentPage.tsx",
    "procedures/ScheduleProcedurePage.tsx",
  ]) {
    const source = fs.readFileSync(path.join(features, file), "utf8");
    assert.match(
      source,
      /registerAsFamilyMember: payload\.registerAsFamilyMember/,
      file,
    );
  }
});
