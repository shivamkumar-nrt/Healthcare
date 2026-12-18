import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { buildSampleSummaryView } from "./consultation-print-sample";
import { CONSULTATION_PRINTABLE_SECTION_IDS } from "./consultation-sections";

/**
 * The sample consultation behind the print design previews in Settings >
 * Consultation Layout (17-11-2026). It wears the clinic's branding and drops
 * the sections the clinic leaves off the print, as the server does.
 */

const clinic = {
  name: "NPM Hospital",
  logoUrl: null,
  primaryColor: "#0f766e",
  secondaryColor: "#334155",
  accentColor: "#c9a24b",
};

function sample(hidden: string[] = []) {
  return buildSampleSummaryView({
    template: "minimal",
    clinic,
    hidden: new Set(hidden),
  });
}

describe("buildSampleSummaryView", () => {
  test("wears the clinic's name, colours and the chosen design", () => {
    const view = sample();
    assert.equal(view.template, "minimal");
    assert.equal(view.clinic.clinicName, "NPM Hospital");
    assert.equal(view.clinic.primaryColor, "#0f766e");
  });

  test("shows every printable section when none is switched off", () => {
    const view = sample();
    assert.ok(view.chiefComplaint);
    assert.ok(view.diagnoses.length);
    assert.ok(view.severity);
    assert.ok(view.prescriptions.length);
    assert.ok(view.content.symptoms.length);
    assert.ok(view.content.allergies.length);
    assert.ok(view.content.followUp.length);
    assert.ok(view.content.examination);
    assert.ok(view.content.investigations.length);
    assert.ok(view.content.procedures.length);
  });

  test("leaves each switched-off section out", () => {
    assert.equal(sample(["chiefComplaint"]).chiefComplaint, "");
    assert.deepEqual(sample(["diagnosis"]).diagnoses, []);
    assert.equal(sample(["diagnosisGrading"]).severity, null);
    assert.deepEqual(sample(["prescriptions"]).prescriptions, []);
    assert.deepEqual(sample(["symptoms"]).content.symptoms, []);
    assert.deepEqual(sample(["allergies"]).content.allergies, []);
    assert.deepEqual(sample(["followUp"]).content.followUp, []);
    assert.equal(sample(["clinicalNotes"]).content.examination, "");
    assert.deepEqual(sample(["labOrders"]).content.investigations, []);
    assert.deepEqual(sample(["procedures"]).content.procedures, []);
  });

  test("everything switched off still leaves a sheet with the patient on it", () => {
    const view = sample([...CONSULTATION_PRINTABLE_SECTION_IDS]);
    assert.equal(view.patient.name, "Rahul Verma");
    assert.deepEqual(view.content.advice, []);
  });
});
