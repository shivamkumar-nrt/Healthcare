import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  FREQUENCY_GROUPS,
  doseSuggestions,
  durationSuggestions,
  filterSuggestOptions,
  formatDuration,
  frequencySuggestions,
  instructionSuggestions,
  medicineFormBadge,
  startFromSuggestions,
  timingSuggestions,
} from "./prescription-table.options.ts";
import { buildStartConsultationPrescriptionPayload } from "./start-consultation-prescription.helpers.ts";

describe("medicine table choices", () => {
  test("offers every frequency the pad asks for", () => {
    const values = FREQUENCY_GROUPS.flatMap((group) => group.options.map((o) => o.value));
    for (const expected of [
      "1-0-1", "1-1-1", "1-0-0", "0-0-1", "1-1-0", "0-1-1",
      "OD", "BD", "TDS", "QID",
      "SOS", "Q4H", "Q6H", "Q8H", "Alternate day", "Once a week", "STAT",
    ]) {
      assert.ok(values.includes(expected), `missing ${expected}`);
    }
    assert.equal(new Set(values).size, values.length, "no duplicate choices");
  });

  test("offers the four-dose and half-dose patterns too", () => {
    const values = FREQUENCY_GROUPS.flatMap((group) => group.options.map((o) => o.value));
    for (const expected of [
      "1-1-1-1", "1-1-1-0", "1-1-1-1/2", "1-1-1-1/4", "1-1-1-3/4",
      "1-1-1-1/3", "1-1-1-2/3", "1-1-1-2", "1/2-0-1/2",
    ]) {
      assert.ok(values.includes(expected), `missing ${expected}`);
    }
  });

  test("every cell narrows its list as the doctor types", () => {
    assert.deepEqual(
      frequencySuggestions("1-1-1-").map((o) => o.value).slice(0, 3),
      ["1-1-1-1", "1-1-1-0", "1-1-1-1/2"],
    );
    // Label or code both find a choice; the code is what is stored.
    assert.equal(frequencySuggestions("twice")[0].value, "BD");
    assert.equal(frequencySuggestions("bd")[0].value, "BD");
    assert.equal(timingSuggestions("bed")[0].value, "At Bedtime");
    assert.ok(instructionSuggestions("sun").some((o) => o.value === "Avoid sun exposure"));
    // Blank shows the whole list.
    assert.equal(timingSuggestions("").length, 5);
  });

  test("a number becomes a duration or a start", () => {
    assert.deepEqual(
      durationSuggestions("5").map((o) => o.value),
      ["5 Days", "5 Weeks", "5 Months"],
    );
    assert.deepEqual(
      durationSuggestions("1").map((o) => o.value),
      ["1 Day", "1 Week", "1 Month"],
    );
    assert.ok(durationSuggestions("").some((o) => o.value === "7 Days"));
    assert.deepEqual(
      startFromSuggestions("3").map((o) => o.value),
      ["Day 3", "After 3 days"],
    );
    assert.equal(startFromSuggestions("week")[0].value, "After 1 week");
  });

  test("matches that start with the text come first", () => {
    const options = [
      { value: "Apply a thin layer", label: "Apply a thin layer" },
      { value: "Avoid sun exposure", label: "Avoid sun exposure" },
      { value: "Sunscreen", label: "Sunscreen" },
    ];
    assert.deepEqual(
      filterSuggestOptions(options, "sun").map((o) => o.value),
      ["Sunscreen", "Avoid sun exposure"],
    );
    assert.equal(formatDuration("1", "Weeks"), "1 Week");
  });

  test("shows the form as a short badge", () => {
    assert.equal(medicineFormBadge("Tablet"), "tablet");
    assert.equal(medicineFormBadge(undefined), "");
    assert.equal(medicineFormBadge("Ointment for external use"), "ointment for…");
  });
});

describe("dose suggestions", () => {
  test("a number is offered in the medicine's own form first", () => {
    assert.deepEqual(doseSuggestions("10", "Tablet Para 650mg Tablet"), [
      "10 tablets",
      "10 capsules",
      "10 ml",
      "10 doses",
    ]);
    assert.deepEqual(doseSuggestions("10", "Capsule"), [
      "10 capsules",
      "10 tablets",
      "10 ml",
      "10 doses",
    ]);
    assert.equal(doseSuggestions("5", "Cough Syrup 100ml")[0], "5 ml");
    assert.equal(doseSuggestions("2", "Eye Drops")[0], "2 drops");
    assert.equal(doseSuggestions("1", "Adapalene Gel")[0], "1 application");
  });

  test("one, a half and a decimal read singular", () => {
    assert.equal(doseSuggestions("1", "Tablet")[0], "1 tablet");
    assert.equal(doseSuggestions("1/2", "Tablet")[0], "1/2 tablet");
    assert.equal(doseSuggestions("0.5", "Tablet")[0], "0.5 tablet");
  });

  test("nothing until a bare number is typed", () => {
    assert.deepEqual(doseSuggestions("", "Tablet"), []);
    assert.deepEqual(doseSuggestions("10 tablets", "Tablet"), []);
    assert.deepEqual(doseSuggestions("ten", "Tablet"), []);
  });

  test("an unknown form still gets the common units", () => {
    assert.deepEqual(doseSuggestions("2", ""), [
      "2 tablets",
      "2 capsules",
      "2 ml",
      "2 doses",
    ]);
  });
});

describe("the medicine table on the consultation", () => {
  test("timing and start-from travel with each line, blanks left out", () => {
    const payload = buildStartConsultationPrescriptionPayload({
      status: "drafted",
      composerMode: null,
      diagnosis: [],
      prescriptions: [
        {
          id: "rx-1",
          medication: "Para 650mg Tablet",
          dosage: "1 tablet",
          frequency: "1-0-1",
          duration: "5 Days",
          instructions: "",
          timing: "After Meal",
          startFrom: " Day 3 ",
          type: "Tablet",
        },
        {
          id: "rx-2",
          medication: "Dolo 650",
          dosage: "",
          frequency: "",
          duration: "",
          instructions: "",
          timing: "",
          startFrom: "  ",
        },
      ],
      clinicalNotes: "",
      symptoms: [],
      allergies: [],
      followUpCount: "",
      followUpFrequency: "",
      followUpDate: "",
      followUpNotes: "",
      advisedProcedures: [],
      advice: "",
      generalInstructions: "",
      aiState: null,
    });

    assert.equal(payload.items[0].timing, "After Meal");
    assert.equal(payload.items[0].startFrom, "Day 3");
    assert.equal(payload.items[1].timing, undefined);
    assert.equal(payload.items[1].startFrom, undefined);
  });

  test("the Prescriptions section is the table with a search bar, not Rx cards", () => {
    const page = readFileSync(join(import.meta.dirname, "StartConsultationPage.tsx"), "utf8");
    assert.match(page, /<ManualPrescriptionTable/);
    assert.match(page, /rows=\{manualPrescriptions\}/);
    assert.match(page, /onAddByName=/);
  });
});
