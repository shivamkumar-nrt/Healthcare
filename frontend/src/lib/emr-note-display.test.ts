import assert from "node:assert/strict";
import test from "node:test";

import {
  parseEmrHumanNotes,
  toHumanReadableEmrText,
} from "./emr-note-display.ts";

test("parseEmrHumanNotes splits marker-backed notes into readable sections", () => {
  const parsed = parseEmrHumanNotes(
    [
      "Steam inhalation advised.",
      "[START_CONSULTATION_SYMPTOMS]",
      "Burning micturition",
      "[START_CONSULTATION_ALLERGIES]",
      "Latex",
      "[START_CONSULTATION_FOLLOW_UP_NOTES]",
      "Review after 5 days",
    ].join("\n\n"),
  );

  assert.deepEqual(parsed, {
    clinicalNotes: "Steam inhalation advised.",
    symptoms: ["Burning micturition"],
    allergies: ["Latex"],
    followUpNotes: "Review after 5 days",
    examination: "",
  });
});

test("the examination marker is read out, never shown raw", () => {
  const value =
    "Mild erythema.\n\n[START_CONSULTATION_EXAMINATION]\nPapules on both cheeks";
  assert.equal(parseEmrHumanNotes(value).examination, "Papules on both cheeks");
  assert.equal(
    toHumanReadableEmrText(value),
    "Mild erythema.\nExamination: Papules on both cheeks",
  );
});

test("toHumanReadableEmrText removes internal marker tokens", () => {
  const text = toHumanReadableEmrText(
    [
      "Steam inhalation advised.",
      "[START_CONSULTATION_SYMPTOMS]",
      "Burning micturition",
      "[START_CONSULTATION_ALLERGIES]",
      "Latex",
    ].join("\n\n"),
  );

  assert.equal(text.includes("[START_CONSULTATION_SYMPTOMS]"), false);
  assert.equal(text.includes("Symptoms: Burning micturition"), true);
  assert.equal(text.includes("Allergies: Latex"), true);
});
