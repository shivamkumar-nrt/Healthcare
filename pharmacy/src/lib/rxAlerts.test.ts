import assert from "node:assert/strict";
import test from "node:test";

import {
  allergyFlagLine,
  allergyFlagsByMedicine,
  allergyLine,
  clinicalAlertLine,
  flagsForLine,
  offPrescriptionRefusal,
  pregnancyLine,
  qtyNotSet,
  recordSubstitution,
  refillLine,
} from "./rxAlerts";

/**
 * The prescription warnings the queue, the counter and the customer screens
 * show: what they say, and that an older server's row (fields missing) says
 * nothing rather than crashing the card.
 */

test("allergies read as one line, and none reads as nothing", () => {
  assert.equal(allergyLine(["Penicillin", " Sulfa "]), "Allergies: Penicillin, Sulfa");
  assert.equal(allergyLine([]), null);
  assert.equal(allergyLine(undefined), null);
  assert.equal(allergyLine(["  "]), null);
});

test("pregnancy status shows only when sent", () => {
  assert.equal(pregnancyLine("Pregnant (2nd trimester)"), "Pregnancy: Pregnant (2nd trimester)");
  assert.equal(pregnancyLine(null), null);
  assert.equal(pregnancyLine(""), null);
});

test("a medicine's allergy flags read as a chip label", () => {
  assert.equal(allergyFlagLine(["Penicillin"]), "Allergy: Penicillin");
  assert.equal(allergyFlagLine([]), null);
  assert.equal(allergyFlagLine(undefined), null);
});

test("refills show only when the prescriber authorised some", () => {
  assert.equal(
    refillLine({ refillsAuthorised: 2, refillsRemaining: 1, refillValidUntil: "2026-12-31" }),
    "Refills left: 1 (till 2026-12-31)",
  );
  assert.equal(refillLine({ refillsAuthorised: 1, refillsRemaining: 0, refillValidUntil: null }), "Refills left: 0");
  assert.equal(refillLine({ refillsAuthorised: 0, refillsRemaining: 0, refillValidUntil: null }), null);
  assert.equal(refillLine({}), null);
});

test("allergy flags are keyed by the matched medicine, merged and de-duplicated", () => {
  const byMedicine = allergyFlagsByMedicine([
    { matchedMedicineId: "amox", allergyFlags: ["Penicillin"] },
    { matchedMedicineId: "amox", allergyFlags: ["Penicillin", "Beta-lactam"] },
    { matchedMedicineId: null, allergyFlags: ["Sulfa"] },
    { matchedMedicineId: "pcm", allergyFlags: [] },
    { matchedMedicineId: "cef" },
  ]);
  assert.deepEqual(byMedicine, { amox: ["Penicillin", "Beta-lactam"] });
});

test("a substitute line carries the flags of the medicine it stands in for", () => {
  const byMedicine = { amox: ["Penicillin"], sub: ["Dye"] };
  assert.deepEqual(flagsForLine(byMedicine, "sub", "amox"), ["Dye", "Penicillin"]);
  assert.deepEqual(flagsForLine(byMedicine, "amox"), ["Penicillin"]);
  assert.deepEqual(flagsForLine(byMedicine, "other", null), []);
});

test("a swap remembers the prescribed medicine across a second swap", () => {
  const first = recordSubstitution({}, "line-1", "A", "B");
  assert.deepEqual(first, { "line-1": "A" });
  const second = recordSubstitution(first, "line-1", "B", "C");
  assert.deepEqual(second, { "line-1": "A" });
});

test("swapping back to the prescribed medicine clears the record", () => {
  const swapped = recordSubstitution({ other: "X" }, "line-1", "A", "B");
  assert.deepEqual(recordSubstitution(swapped, "line-1", "B", "A"), { other: "X" });
});

test("a customer's clinical alerts read as one line", () => {
  assert.equal(
    clinicalAlertLine({ allergies: ["Penicillin"], pregnancyStatus: "Pregnant" }),
    "Allergies: Penicillin · Pregnancy: Pregnant",
  );
  assert.equal(clinicalAlertLine({ allergies: [], pregnancyStatus: "Lactating" }), "Pregnancy: Lactating");
  assert.equal(clinicalAlertLine({ allergies: [], pregnancyStatus: null }), null);
  assert.equal(clinicalAlertLine(undefined), null);
});

test("a stocked line with no read quantity is flagged; unmatched and older rows are not", () => {
  assert.equal(qtyNotSet({ matchedMedicineId: "m1", prescribedQtySource: null }), true);
  assert.equal(qtyNotSet({ matchedMedicineId: "m1", prescribedQtySource: "calculated" }), false);
  assert.equal(qtyNotSet({ matchedMedicineId: "m1", prescribedQtySource: "legacy" }), false);
  assert.equal(qtyNotSet({ matchedMedicineId: "m1" }), false);
  assert.equal(qtyNotSet({ matchedMedicineId: null, prescribedQtySource: null }), false);
});

test("a prescription bill takes over-the-counter extras but refuses prescription-only ones it does not owe", () => {
  const owed = ["m-rx"];
  assert.equal(offPrescriptionRefusal({ medicineId: "m-rx", medicineName: "Combiflam", rxOnly: true }, owed), null);
  assert.equal(offPrescriptionRefusal({ medicineId: "m-otc", medicineName: "Sunscreen", rxOnly: false }, owed), null);
  assert.match(
    offPrescriptionRefusal({ medicineId: "m-other", medicineName: "Azithral", rxOnly: true }, owed) ?? "",
    /Azithral is not left to give/,
  );
  assert.equal(offPrescriptionRefusal({ medicineId: "m-other", medicineName: "Azithral", rxOnly: true }, null), null);
});
