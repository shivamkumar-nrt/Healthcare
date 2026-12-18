import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { GradingScore } from "@/services/diagnosis-grading.service";

import {
  bandPhrase,
  buildGradedDiagnosisSentence,
  buildGradedExaminationNote,
  scoreFor,
  setScore,
} from "./diagnosis-grading.helpers.ts";

function scores(
  entries: Array<[GradingScore["kind"], string, number]>,
): GradingScore[] {
  return entries.map(([kind, field, value]) => ({ kind, field, value }));
}

/**
 * This mirrors the backend generator so the doctor sees the sentence update as
 * they click. Both are pinned to the same worked examples from the clinic's
 * grading workbook, so a drift between them fails here or in the backend spec
 * rather than showing one sentence and saving another.
 */
describe("preview sentence matches the workbook", () => {
  test("reproduces worked example 1 (Acne & Related) exactly", () => {
    const sentence = buildGradedDiagnosisSentence({
      description: "Acne vulgaris (papulopustular)",
      scores: scores([
        ["lesion", "Comedones", 6],
        ["lesion", "Papules", 5],
        ["lesion", "Pustules", 3],
        ["lesion", "Nodules", 0],
        ["location", "Jawline", 3],
        ["location", "Back", 2],
        ["associated", "Post-inflammatory erythema/marks", 2],
      ]),
    });

    assert.equal(
      sentence,
      "Acne vulgaris (papulopustular) with moderate comedones, moderate papules, " +
        "and mild pustules, predominantly involving the jawline (moderate) and " +
        "back (mild), with mild post-inflammatory erythema.",
    );
  });

  test("reproduces worked example 2 (Papulosquamous)", () => {
    const sentence = buildGradedDiagnosisSentence({
      description: "Psoriasis vulgaris (plaque type)",
      scores: scores([
        ["lesion", "Erythema", 7],
        ["lesion", "Plaques/Papules", 6],
        ["lesion", "Scaling", 6],
        ["location", "Extensor elbows/knees", 4],
        ["location", "Scalp", 3],
        ["location", "Trunk", 2],
        ["associated", "Itch", 3],
        ["associated", "Auspitz sign / pinpoint bleeding", 2],
      ]),
    });

    assert.equal(
      sentence,
      "Psoriasis vulgaris (plaque type) with severe erythema, moderate plaques, " +
        "and moderate scaling, predominantly involving the extensor elbows/knees " +
        "(marked), scalp (moderate), and trunk (mild), with moderate itch and " +
        "mild Auspitz sign.",
    );
  });
});

describe("band boundaries", () => {
  test("uses a different scale for lesions than for involvement", () => {
    assert.equal(bandPhrase("lesion", 3), "mild");
    assert.equal(bandPhrase("associated", 3), "moderate");
    assert.equal(bandPhrase("lesion", 7), "severe");
    assert.equal(bandPhrase("location", 5), "severe");
  });

  test("clamps a value outside the scale rather than failing", () => {
    assert.equal(bandPhrase("location", 99), "severe");
    assert.equal(bandPhrase("lesion", -4), "none");
  });
});

describe("sentence assembly", () => {
  test("orders each clause worst-first and omits unclicked fields", () => {
    const sentence = buildGradedDiagnosisSentence({
      description: "D",
      scores: scores([
        ["lesion", "Scaling", 2],
        ["lesion", "Erythema", 9],
        ["lesion", "Pustules", 0],
      ]),
    });

    assert.equal(sentence, "D with severe erythema and mild scaling.");
  });

  test("replaces grading with a referral line when severe by definition", () => {
    const sentence = buildGradedDiagnosisSentence({
      description: "Melanoma",
      severeByDefinition: true,
      scores: scores([["lesion", "Papules", 3]]),
    });

    assert.ok(sentence.includes("urgent specialist referral advised"));
    assert.ok(!sentence.includes("mild papules"));
  });

  test("says so when everything scored zero", () => {
    assert.equal(
      buildGradedDiagnosisSentence({ description: "D", scores: [] }),
      "D - no active findings recorded on examination.",
    );
  });

  test("writes one sentence per graded diagnosis", () => {
    const note = buildGradedExaminationNote([
      { description: "A", scores: scores([["lesion", "Papules", 5]]) },
      { description: "B", scores: scores([["associated", "Itch", 1]]) },
    ]);

    assert.equal(note, "A with moderate papules. B with trace itch.");
  });
});

describe("score editing", () => {
  test("reads an unclicked field as zero", () => {
    assert.equal(scoreFor([], "lesion", "Papules"), 0);
  });

  test("sets and replaces a value", () => {
    let current = setScore([], "lesion", "Papules", 4);
    assert.equal(scoreFor(current, "lesion", "Papules"), 4);
    current = setScore(current, "lesion", "Papules", 7);
    assert.equal(scoreFor(current, "lesion", "Papules"), 7);
    assert.equal(current.length, 1);
  });

  test("drops the field when set back to zero", () => {
    const current = setScore(
      setScore([], "lesion", "Papules", 4),
      "lesion",
      "Papules",
      0,
    );
    assert.deepEqual(current, []);
  });

  test("keeps the same field name on different scales apart", () => {
    let current = setScore([], "lesion", "Pustules", 5);
    current = setScore(current, "associated", "Pustules", 2);
    assert.equal(scoreFor(current, "lesion", "Pustules"), 5);
    assert.equal(scoreFor(current, "associated", "Pustules"), 2);
  });
});
