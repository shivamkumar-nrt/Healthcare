import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { getDiagnosisSuggestions } from "./start-consultation-diagnosis.helpers.ts";

const ICD_CODES = [
  { code: "I10", description: "Essential Hypertension" },
  { code: "E11.9", description: "Type 2 Diabetes Mellitus" },
  { code: "J06.9", description: "Acute Upper Respiratory Infection" },
];

describe("start consultation diagnosis helpers", () => {
  test("returns default suggestions when the query is empty", () => {
    assert.deepEqual(
      getDiagnosisSuggestions(ICD_CODES, "").map((item) => item.code),
      ["I10", "E11.9", "J06.9"],
    );
  });

  test("filters suggestions by ICD code and description text", () => {
    assert.deepEqual(
      getDiagnosisSuggestions(ICD_CODES, "hyper").map((item) => item.code),
      ["I10"],
    );
    assert.deepEqual(
      getDiagnosisSuggestions(ICD_CODES, "E11").map((item) => item.code),
      ["E11.9"],
    );
  });

  test("omits diagnoses that are already selected", () => {
    assert.deepEqual(
      getDiagnosisSuggestions(ICD_CODES, "", [
        { code: "I10", description: "Essential Hypertension" },
      ]).map((item) => item.code),
      ["E11.9", "J06.9"],
    );
  });

  test("keeps sibling masters that share an ICD code", () => {
    const acne = [
      { code: "L70.0", description: "Acne vulgaris - comedonal" },
      { code: "L70.0", description: "Acne vulgaris - papulopustular" },
      { code: "L70.0", description: "Acne vulgaris - nodulocystic" },
    ];

    assert.deepEqual(
      getDiagnosisSuggestions(acne, "", [
        { code: "L70.0", description: "Acne vulgaris - comedonal" },
      ]).map((item) => item.description),
      ["Acne vulgaris - papulopustular", "Acne vulgaris - nodulocystic"],
    );
  });
});
