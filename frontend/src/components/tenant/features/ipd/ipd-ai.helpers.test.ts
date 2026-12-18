import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dictationFileName,
  formatElapsed,
  lineStateFromDraft,
  linePlacementProblem,
  matchBadge,
  pickRecorderMimeType,
  placementPayload,
} from "./ipd-ai.helpers.ts";

const matchedLine = {
  spokenName: "Paracetamol",
  strength: "650 mg",
  unclear: false,
  order: { doseAmount: 650, doseUnit: "mg", route: "Oral", frequency: "BD" as const, durationDays: 3, prnIndication: "", instructions: "" },
  match: { status: "matched" as const, medicineId: "m1", confidence: 1, candidates: [] },
  safety: null,
  problems: [],
};
const unmatchedLine = {
  ...matchedLine,
  spokenName: "Meropenem",
  order: { ...matchedLine.order, doseAmount: null, doseUnit: null, route: null, frequency: null, durationDays: null },
  match: { status: "unmatched" as const, medicineId: null, confidence: 0.2, candidates: [] },
};
const noSafety = { patientAllergies: [], allergies: [], interactions: [], duplicates: [], isHighAlert: false, requiresOverride: false };
const flagged = { ...noSafety, allergies: [{ allergy: "Ceftriaxone", reason: "name" }], requiresOverride: true };

describe("recorder", () => {
  it("prefers webm with opus and falls back to what the browser supports", () => {
    assert.equal(pickRecorderMimeType(() => true), "audio/webm;codecs=opus");
    assert.equal(pickRecorderMimeType((t) => t === "audio/mp4"), "audio/mp4");
    assert.equal(pickRecorderMimeType(() => false), null);
  });
  it("names the file for the format", () => {
    assert.equal(dictationFileName("audio/mp4", 5), "dictation-5.mp4");
    assert.equal(dictationFileName("audio/webm;codecs=opus", 5), "dictation-5.webm");
    assert.equal(dictationFileName("audio/ogg", 5), "dictation-5.ogg");
  });
  it("shows elapsed time", () => {
    assert.equal(formatElapsed(83), "1:23");
    assert.equal(formatElapsed(-4), "0:00");
  });
});

describe("a medicine line from the draft", () => {
  it("starts with the medicine chosen only when it matched", () => {
    assert.equal(lineStateFromDraft(matchedLine).medicineId, "m1");
    assert.equal(lineStateFromDraft(unmatchedLine).medicineId, null);
  });

  it("leaves what the assistant could not read empty rather than guessing", () => {
    const state = lineStateFromDraft(unmatchedLine);
    assert.deepEqual([state.doseAmount, state.doseUnit, state.route, state.frequency], ["", "", "", ""]);
  });

  it("cannot be placed until every field is filled, and says which is missing", () => {
    const state = lineStateFromDraft(unmatchedLine);
    assert.match(linePlacementProblem(state, null) ?? "", /medicine/);
    const chosen = { ...state, medicineId: "m2" };
    assert.match(linePlacementProblem(chosen, null) ?? "", /dose/);
    const withDose = { ...chosen, doseAmount: "1", doseUnit: "g" };
    assert.match(linePlacementProblem(withDose, null) ?? "", /route/);
    assert.match(linePlacementProblem({ ...withDose, route: "IV" }, null) ?? "", /how often/);
    assert.equal(linePlacementProblem({ ...withDose, route: "IV", frequency: "Q8H" }, null), null);
  });

  it("needs a reason for an as-needed order and for passing a warning", () => {
    const ready = lineStateFromDraft(matchedLine);
    assert.equal(linePlacementProblem(ready, noSafety), null);
    assert.match(linePlacementProblem({ ...ready, frequency: "PRN" }, noSafety) ?? "", /as-needed/);
    assert.match(linePlacementProblem(ready, flagged) ?? "", /reason/);
    assert.equal(linePlacementProblem({ ...ready, overrideReason: "Tolerated before" }, flagged), null);
  });

  it("refuses a nonsense dose or duration", () => {
    const ready = lineStateFromDraft(matchedLine);
    assert.match(linePlacementProblem({ ...ready, doseAmount: "-2" }, null) ?? "", /dose/);
    assert.match(linePlacementProblem({ ...ready, doseAmount: "abc" }, null) ?? "", /dose/);
    assert.match(linePlacementProblem({ ...ready, durationDays: "200" }, null) ?? "", /Duration/);
  });

  it("sends the draft id and only the fields that apply", () => {
    const state = lineStateFromDraft(matchedLine);
    assert.deepEqual(placementPayload(state, "d1", null), {
      medicineId: "m1",
      doseAmount: 650,
      doseUnit: "mg",
      route: "Oral",
      frequency: "BD",
      durationDays: 3,
      aiDraftId: "d1",
    });
    const flaggedPayload = placementPayload({ ...state, overrideReason: " Tolerated before " }, "d1", flagged);
    assert.equal(flaggedPayload.overrideReason, "Tolerated before");
    const prn = placementPayload({ ...state, frequency: "PRN", prnIndication: "fever", durationDays: "" }, "d1", null);
    assert.equal(prn.prnIndication, "fever");
    assert.equal("durationDays" in prn, false);
  });
});

describe("match badge", () => {
  it("tells matched, ambiguous and not-found apart, and notes a pick", () => {
    assert.equal(matchBadge(matchedLine, "m1").label, "Matched");
    assert.equal(matchBadge({ ...unmatchedLine, match: { ...unmatchedLine.match, status: "ambiguous" } }, null).tone, "warn");
    assert.equal(matchBadge(unmatchedLine, null).tone, "bad");
    assert.equal(matchBadge(unmatchedLine, "m9").label, "Medicine chosen");
  });
});
