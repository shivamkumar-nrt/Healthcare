import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildVitalsPayload,
  calculateNEWS2,
  getClinicalAlerts,
  parseQuickVitalsInput,
  getVitalsValidationIssuesFromFormValues,
  hasImpossibleValidationIssues,
  type SmartVitalsFormValues,
} from "./consultation-vitals.helpers.ts";

function createValues(
  overrides: Partial<SmartVitalsFormValues> = {},
): SmartVitalsFormValues {
  return {
    systolic: "120",
    diastolic: "80",
    pulse: "72",
    temp: "98.6",
    spo2: "98",
    respiratoryRate: "16",
    weight: "70",
    height: "170",
    painScore: 2,
    notes: "",
    ...overrides,
  };
}

describe("consultation vitals helpers", () => {
  test("distinguishes impossible and warning validation issues", () => {
    const impossibleIssues = getVitalsValidationIssuesFromFormValues(
      createValues({
        systolic: "80",
        diastolic: "90",
      }),
    );
    assert.equal(hasImpossibleValidationIssues(impossibleIssues), true);
    assert.ok(
      impossibleIssues.some(
        (issue) =>
          issue.type === "impossible" && issue.field === "bp",
      ),
    );

    const warningIssues = getVitalsValidationIssuesFromFormValues(
      createValues({
        respiratoryRate: "61",
      }),
    );
    assert.equal(hasImpossibleValidationIssues(warningIssues), false);
    assert.ok(
      warningIssues.some(
        (issue) =>
          issue.type === "unlikely" && issue.field === "rr",
      ),
    );
  });

  test("computes NEWS2 and clinical alerts from severe vitals", () => {
    const news2 = calculateNEWS2(85, 120, 102.5, 89, 28, true);
    assert.deepEqual(news2, {
      score: 15,
      risk: "High",
      colorClassName: "text-red-600 dark:text-red-400",
    });

    const alerts = getClinicalAlerts(85, 55, 120, 102.5, 89, 28, 8);
    assert.ok(
      alerts.some((alert) => alert.title === "Possible Shock"),
    );
    assert.ok(
      alerts.some((alert) => alert.title === "Respiratory Distress"),
    );
    assert.ok(
      alerts.some((alert) => alert.title === "Pain-Related Vital Elevation"),
    );
  });

  test("maps form values into the vitals upsert payload", () => {
    const payload = buildVitalsPayload(
      createValues({
        systolic: "132",
        diastolic: "86",
        pulse: "88",
        temp: "99.1",
        spo2: "97",
        respiratoryRate: "18",
        weight: "73.5",
        height: "172",
        painScore: 4,
        notes: "Patient mildly anxious",
      }),
    );

    assert.deepEqual(payload, {
      bp: "132/86",
      pulse: 88,
      temp: 99.1,
      spo2: 97,
      weight: 73.5,
      height: 172,
      respiratoryRate: 18,
      painScore: 4,
      notes: "Patient mildly anxious",
    });
  });

  test("parses quick vitals input in positional format", () => {
    const parsed = parseQuickVitalsInput("120/80 72 98.6 98 16");

    assert.deepEqual(parsed, {
      systolic: "120",
      diastolic: "80",
      pulse: "72",
      temp: "98.6",
      spo2: "98",
      respiratoryRate: "16",
      fieldsFound: ["BP", "Pulse", "Temp", "SpO2", "RR"],
    });
  });

  test("parses quick vitals input in labeled format", () => {
    const parsed = parseQuickVitalsInput(
      "bp 130/85 p 78 t 99.2 spo2 96 rr 18 wt 72 ht 170 pain 3",
    );

    assert.deepEqual(parsed, {
      systolic: "130",
      diastolic: "85",
      pulse: "78",
      temp: "99.2",
      spo2: "96",
      respiratoryRate: "18",
      weight: "72",
      height: "170",
      painScore: 3,
      fieldsFound: [
        "BP",
        "Pulse",
        "Temp",
        "SpO2",
        "RR",
        "Weight",
        "Height",
        "Pain",
      ],
    });
  });
});
