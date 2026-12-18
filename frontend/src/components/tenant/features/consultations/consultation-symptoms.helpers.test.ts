import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  formatSymptomEntry,
  parseSymptomEntry,
  symptomName,
  updateSymptomEntry,
} from "./consultation-symptoms.helpers.ts";

describe("a symptom with its location and duration", () => {
  test("round-trips through the readable text it is stored as", () => {
    const text = formatSymptomEntry({
      name: "Itching",
      location: "Forearms",
      duration: "1 to 2 weeks",
    });
    assert.equal(text, "Itching (Location: Forearms; Duration: 1 to 2 weeks)");
    assert.deepEqual(parseSymptomEntry(text), {
      name: "Itching",
      location: "Forearms",
      duration: "1 to 2 weeks",
    });
  });

  test("either detail may be missing", () => {
    assert.equal(
      formatSymptomEntry({ name: "Redness", location: "", duration: "Since birth" }),
      "Redness (Duration: Since birth)",
    );
    assert.deepEqual(parseSymptomEntry("Redness (Duration: Since birth)"), {
      name: "Redness",
      location: "",
      duration: "Since birth",
    });
    assert.equal(formatSymptomEntry({ name: "Hives", location: " ", duration: "" }), "Hives");
  });

  test("a symptom saved before the columns reads as a bare name", () => {
    assert.deepEqual(parseSymptomEntry("Dry cough"), {
      name: "Dry cough",
      location: "",
      duration: "",
    });
    // Brackets that are part of a name are not mistaken for details.
    assert.equal(symptomName("Rash (non-itchy)"), "Rash (non-itchy)");
  });

  test("changing one field keeps the others", () => {
    const list = ["Itching (Location: Forearms)", "Dandruff"];
    const next = updateSymptomEntry(list, 0, "duration", "4 to 7 days");
    assert.deepEqual(next, [
      "Itching (Location: Forearms; Duration: 4 to 7 days)",
      "Dandruff",
    ]);
    assert.equal(symptomName(next[0]), "Itching");
  });

  test("typing keeps the space between words", () => {
    // Each keystroke is stored and read back; "2 " must stay "2 ".
    let list = ["Itching"];
    list = updateSymptomEntry(list, 0, "duration", "2 ");
    assert.equal(parseSymptomEntry(list[0]).duration, "2 ");
    list = updateSymptomEntry(list, 0, "duration", "2 w");
    assert.equal(parseSymptomEntry(list[0]).duration, "2 w");
  });

  test("the consultation's Symptoms section is the three-column table", () => {
    const page = readFileSync(join(import.meta.dirname, "StartConsultationPage.tsx"), "utf8");
    assert.match(page, /<ConsultationSymptomsTable/);
    // Already-added symptoms are matched by name, not by their full text.
    assert.match(page, /symptoms\.map\(symptomName\)/);
  });
});
