import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  EMPTY_FIELD,
  formatEmergencyContact,
  formatPatientAddress,
  formatPatientDateOfBirth,
} from "./quick-view-patient.helpers.ts";

/**
 * Patients > All Patients > quick view of a patient registered without an
 * address or emergency contact showed ", , -" under Address and "()" under
 * Emergency Contact.
 */

describe("patient quick view: address", () => {
  test("nothing on file reads as a dash, not stray punctuation", () => {
    assert.equal(formatPatientAddress({ address: "", city: "", state: "", pincode: "" }), EMPTY_FIELD);
    assert.equal(formatPatientAddress({}), EMPTY_FIELD);
    assert.equal(formatPatientAddress({ address: "  ", city: null, state: undefined, pincode: " " }), EMPTY_FIELD);
  });

  test("the parts that exist are joined, with the pincode after a dash", () => {
    assert.equal(
      formatPatientAddress({ address: "12 MG Road", city: "Pune", state: "Maharashtra", pincode: "411001" }),
      "12 MG Road, Pune, Maharashtra - 411001",
    );
    assert.equal(formatPatientAddress({ address: "", city: "Pune", state: "", pincode: "" }), "Pune");
    assert.equal(formatPatientAddress({ city: "Pune", pincode: "411001" }), "Pune - 411001");
    assert.equal(formatPatientAddress({ pincode: "411001" }), "411001");
  });
});

describe("patient quick view: emergency contact", () => {
  test("never renders empty brackets", () => {
    assert.equal(formatEmergencyContact("", ""), EMPTY_FIELD);
    assert.equal(formatEmergencyContact(null, undefined), EMPTY_FIELD);
    assert.equal(formatEmergencyContact("Ramesh", ""), "Ramesh");
    assert.equal(formatEmergencyContact("", "Father"), "Father");
    assert.equal(formatEmergencyContact("Ramesh", "Father"), "Ramesh (Father)");
  });
});

describe("patient quick view: date of birth", () => {
  test("a missing or unreadable date is a dash, not 'Invalid Date'", () => {
    assert.equal(formatPatientDateOfBirth(""), EMPTY_FIELD);
    assert.equal(formatPatientDateOfBirth(null), EMPTY_FIELD);
    assert.equal(formatPatientDateOfBirth("not a date"), EMPTY_FIELD);
  });

  test("a bare date keeps its calendar day", () => {
    const shown = formatPatientDateOfBirth("2012-12-12");
    assert.ok(shown.startsWith("12 "), shown);
    assert.ok(shown.includes("2012"), shown);
  });
});

test("the quick view uses these rather than gluing raw fields together", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "QuickViewPatient.tsx"), "utf8");
  assert.ok(!source.includes("{patient.address}, {patient.city}"), "no raw address join");
  assert.ok(!source.includes("{patient.emergencyContact} ({patient.relationship})"), "no raw contact join");
  assert.ok(source.includes("{addressText}"));
  assert.ok(source.includes("formatEmergencyContact(patient.emergencyContact, patient.relationship)"));
  assert.ok(source.includes("formatPatientDateOfBirth(patient.dateOfBirth)"));
  for (const field of ["email", "bloodGroup", "policyNumber"]) {
    assert.ok(source.includes(`displayOptionalText(patient.${field}, EMPTY_FIELD)`), field);
  }
});
