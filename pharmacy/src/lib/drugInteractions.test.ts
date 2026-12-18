import assert from "node:assert/strict";
import test from "node:test";

import {
  buildInteractionPayload,
  interactionLine,
  majorInteractionConfirm,
  type FoundInteraction,
} from "./drugInteractions";

const found = (overrides: Partial<FoundInteraction>): FoundInteraction => ({
  ruleId: "r-1",
  severity: "Major",
  effect: "Raised intracranial pressure.",
  advice: "Avoid together.",
  first: { medicineId: "a", name: "Isotroin 20", ingredient: "isotretinoin" },
  second: { medicineId: "b", name: "Doxt-SL", ingredient: "doxycycline" },
  ...overrides,
});

test("the counter line names both medicines, the severity and the effect", () => {
  assert.equal(
    interactionLine(found({})),
    "Major interaction: Isotroin 20 + Doxt-SL — Raised intracranial pressure.",
  );
});

test("only Major interactions ask for a confirmation before the bill completes", () => {
  assert.equal(majorInteractionConfirm([found({ severity: "Moderate" })]), null);
  assert.equal(majorInteractionConfirm([]), null);
  const text = majorInteractionConfirm([found({}), found({ severity: "Minor" })]) ?? "";
  assert.match(text, /a major drug interaction/);
  assert.match(text, /Isotroin 20 \+ Doxt-SL: Raised intracranial pressure\. Avoid together\./);
  assert.match(majorInteractionConfirm([found({}), found({ ruleId: "r-2" })]) ?? "", /2 major drug interactions/);
});

test("the master form needs two different ingredients and an effect", () => {
  const base = {
    ingredientA: "Isotretinoin",
    ingredientB: "Doxycycline",
    severity: "Major" as const,
    effect: "Raised intracranial pressure.",
    advice: "  ",
    isActive: true,
  };
  const built = buildInteractionPayload(base);
  assert.equal(built.ok, true);
  assert.deepEqual(built.ok && built.payload, {
    ingredientA: "Isotretinoin",
    ingredientB: "Doxycycline",
    severity: "Major",
    effect: "Raised intracranial pressure.",
    isActive: true,
  });
  assert.deepEqual(buildInteractionPayload({ ...base, ingredientB: "isotretinoin" }), {
    ok: false,
    field: "ingredientB",
    error: "An interaction needs two different ingredients.",
  });
  assert.equal(buildInteractionPayload({ ...base, ingredientA: "ab" }).ok, false);
  assert.equal(buildInteractionPayload({ ...base, effect: "" }).ok, false);
});
