import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  applyDosingSuggestion,
  dosingCacheKey,
  formDosingDefaults,
  isUndosedForm,
  type DosingSuggestion,
} from "./medicine-dosing.helpers.ts";
import { FREQUENCY_OPTIONS } from "./prescription-table.options.ts";

const blankRow = {
  dosage: "",
  frequency: "",
  timing: "",
  duration: "",
  instructions: "",
};

const suggestion = (
  fields: Partial<Omit<DosingSuggestion, "alternatives">>,
): DosingSuggestion => ({
  dosage: "",
  frequency: "",
  timing: "",
  duration: "",
  instructions: "",
  alternatives: { dosage: [], frequency: [], timing: [], duration: [] },
  ...fields,
});

describe("formDosingDefaults", () => {
  test("doses each form in its own unit", () => {
    assert.equal(formDosingDefaults("Tablet")?.dosage, "1 tablet");
    assert.equal(formDosingDefaults("Capsule")?.dosage, "1 capsule");
    assert.equal(formDosingDefaults("Syrup")?.dosage, "5 ml");
    assert.equal(formDosingDefaults("Eye drops")?.dosage, "1 drop");
    assert.equal(formDosingDefaults("Inhaler")?.dosage, "2 puffs");
    assert.equal(formDosingDefaults("Sachet")?.dosage, "1 sachet");
    assert.equal(formDosingDefaults("Lotion")?.dosage, "Thin layer");
  });

  test("gives topicals no meal timing and oral forms one", () => {
    assert.equal(formDosingDefaults("Cream")?.timing, "");
    assert.equal(formDosingDefaults("Shampoo")?.timing, "");
    assert.equal(formDosingDefaults("Tablet")?.timing, "After Meal");
  });

  test("reads the form from the name when the catalogue has none", () => {
    const shampoo = formDosingDefaults(undefined, "shampoo");
    assert.equal(shampoo?.frequency, "Twice a week");
    assert.equal(formDosingDefaults("", "Dolo 650 Tab")?.dosage, "1 tablet");
    assert.equal(
      formDosingDefaults("Solution", "Minoxidil 5% topical solution")?.dosage,
      "Thin layer",
    );
  });

  test("takes oral drops as a liquid, not eye drops", () => {
    assert.equal(formDosingDefaults("Oral drops")?.dosage, "5 ml");
  });

  test("does not guess injections, insulin or an unknown form", () => {
    assert.equal(formDosingDefaults("Injection"), null);
    assert.equal(formDosingDefaults("Insulin pen"), null);
    assert.equal(formDosingDefaults(undefined, "Azithral"), null);
    assert.equal(formDosingDefaults(), null);
  });

  test("lets the stocked form decide over the name", () => {
    assert.equal(formDosingDefaults("Lotion", "Para Tablet")?.dosage, "Thin layer");
    assert.equal(formDosingDefaults("", "Para Tablet")?.dosage, "1 tablet");
    assert.equal(formDosingDefaults("Nasal Spray")?.dosage, "2 puffs");
    assert.equal(formDosingDefaults("Foam")?.dosage, "Thin layer");
    // A stated form with no usual regimen is not overruled by the name.
    assert.equal(formDosingDefaults("Patch", "Nicotex Tablet"), null);
  });

  test("suggests nothing for devices and consumables", () => {
    assert.equal(isUndosedForm("Device"), true);
    assert.equal(isUndosedForm("Consumable"), true);
    assert.equal(isUndosedForm("Tablet"), false);
    assert.equal(formDosingDefaults("Device", "Glucometer strip"), null);
  });

  test("only offers frequencies the table knows", () => {
    const known = new Set(FREQUENCY_OPTIONS.map((option) => option.value));
    for (const form of [
      "Tablet",
      "Capsule",
      "Syrup",
      "Eye drops",
      "Inhaler",
      "Nasal spray",
      "Sachet",
      "Cream",
      "Shampoo",
      "Face wash",
      "Sunscreen",
      "Solution",
    ]) {
      const regimen = formDosingDefaults(form);
      assert.ok(regimen, form);
      for (const frequency of [
        regimen.frequency,
        ...regimen.alternatives.frequency,
      ]) {
        assert.ok(known.has(frequency), `${form}: ${frequency}`);
      }
    }
  });
});

describe("applyDosingSuggestion", () => {
  test("fills an empty row and records what it filled", () => {
    const { row, fill } = applyDosingSuggestion(
      blankRow,
      suggestion({ dosage: "5 ml", frequency: "TDS", duration: "5 Days" }),
    );
    assert.deepEqual(row, {
      ...blankRow,
      dosage: "5 ml",
      frequency: "TDS",
      duration: "5 Days",
    });
    assert.deepEqual(fill, {
      dosage: "5 ml",
      frequency: "TDS",
      duration: "5 Days",
    });
  });

  test("never replaces what the doctor wrote", () => {
    const { row, fill } = applyDosingSuggestion(
      { ...blankRow, dosage: "1", frequency: "OD" },
      suggestion({ dosage: "1 application", frequency: "Twice a week" }),
    );
    assert.equal(row.dosage, "1");
    assert.equal(row.frequency, "OD");
    assert.deepEqual(fill, {});
  });

  test("lets the AI refine an untouched form fill but not an edited one", () => {
    const first = applyDosingSuggestion(
      blankRow,
      suggestion({
        dosage: "5 ml",
        frequency: "TDS",
        timing: "After Meal",
        duration: "5 Days",
        instructions: "Shake well before use",
      }),
    );
    // The doctor changes the duration after the form's fill.
    const edited = { ...first.row, duration: "10 Days" };

    const second = applyDosingSuggestion(
      edited,
      suggestion({
        dosage: "Thin layer",
        frequency: "BD",
        timing: "",
        duration: "1 Month",
        instructions: "",
      }),
      first.fill,
    );

    assert.deepEqual(second.row, {
      dosage: "Thin layer",
      frequency: "BD",
      // An empty timing from the AI clears the guessed meal timing.
      timing: "",
      duration: "10 Days",
      // An empty instruction keeps the earlier, still untouched one.
      instructions: "Shake well before use",
    });
    assert.deepEqual(second.fill, {
      dosage: "Thin layer",
      frequency: "BD",
      instructions: "Shake well before use",
    });
  });
});

describe("dosingCacheKey", () => {
  test("is the same for the same medicine however it is written", () => {
    assert.equal(
      dosingCacheKey({ medicine: " Shampoo ", form: "SHAMPOO" }),
      dosingCacheKey({ medicine: "shampoo", form: "shampoo" }),
    );
    assert.notEqual(
      dosingCacheKey({ medicine: "Para", strength: "500mg" }),
      dosingCacheKey({ medicine: "Para", strength: "650mg" }),
    );
  });
});
