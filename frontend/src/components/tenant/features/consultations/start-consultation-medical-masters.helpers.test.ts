import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  appendCommaSeparatedUniqueValue,
  getNamedMedicalMasterSuggestions,
} from "./start-consultation-medical-masters.helpers.ts";

const MASTER_ITEMS = [
  { name: "Fever", description: "Elevated body temperature" },
  { name: "Dry cough", description: "Non-productive cough" },
  { name: "Dust", description: "Allergic symptoms triggered by dust" },
];

describe("start consultation medical master helpers", () => {
  test("filters named medical master suggestions and excludes selected items", () => {
    assert.deepEqual(
      getNamedMedicalMasterSuggestions(MASTER_ITEMS, "cou", ["Dust"]).map(
        (item) => item.name,
      ),
      ["Dry cough"],
    );
  });

  test("commits a picked suggestion over the partial term it was searched with", () => {
    assert.equal(appendCommaSeparatedUniqueValue("", "Fever"), "Fever");
    // The trailing segment is the lookup query, so accepting a suggestion
    // replaces it instead of leaving the typo behind as its own complaint.
    assert.equal(appendCommaSeparatedUniqueValue("Fev", "Fever"), "Fever");
    assert.equal(
      appendCommaSeparatedUniqueValue("Fever, cou", "Dry cough"),
      "Fever, Dry cough",
    );
  });

  test("keeps committed entries when there is no partial term to replace", () => {
    assert.equal(
      appendCommaSeparatedUniqueValue("Fever, ", "Cough"),
      "Fever, Cough",
    );
    assert.equal(appendCommaSeparatedUniqueValue("Fever,", "Cough"), "Fever, Cough");
  });

  test("does not duplicate a value already committed", () => {
    assert.equal(
      appendCommaSeparatedUniqueValue("Fever, Cough, fev", "Fever"),
      "Fever, Cough",
    );
  });
});
