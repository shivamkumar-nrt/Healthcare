import assert from "node:assert/strict";
import test from "node:test";

import {
  dosageProfile,
  isColdChainStorage,
  mergeOptions,
  scheduleNeedsRx,
  STANDARD_DOSAGE_FORMS,
} from "./itemStandards";

// The item form's validation moved to itemDraft.ts, with its tests.

test("a prescription-only schedule is recognised in any case", () => {
  assert.equal(scheduleNeedsRx("h"), true);
  assert.equal(scheduleNeedsRx(""), false);
});

test("a dosage form brings its usual units", () => {
  assert.deepEqual(
    [dosageProfile("tablet")?.salesUnit, dosageProfile("tablet")?.purchaseUnit, dosageProfile("Tablet")?.unitsPerPurchaseUnit],
    ["Tablet", "Strip", 10],
  );
  assert.equal(dosageProfile(" cream ")?.salesUnit, "Tube");
  assert.equal(dosageProfile("unheard of"), null);
  assert.ok(STANDARD_DOSAGE_FORMS.includes("Lotion"));
});

test("the clinic's own entries come first and standards fill in the rest", () => {
  assert.deepEqual(mergeOptions(["tablet", "Sun Cream"], ["Tablet", "Cream"]), {
    own: ["tablet", "Sun Cream"],
    standard: ["Cream"],
  });
});

test("a 2–8°C storage statement is the cold chain", () => {
  assert.equal(isColdChainStorage("Store at 2–8°C (refrigerate). Do not freeze"), true);
  assert.equal(isColdChainStorage("Store at 2-8 C"), true);
  assert.equal(isColdChainStorage("Store below 25°C"), false);
});
