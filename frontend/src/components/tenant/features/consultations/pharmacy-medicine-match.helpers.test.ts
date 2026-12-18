import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  describeUnmatchedMedicines,
  findExactPharmacyMedicine,
  findPharmacyMedicine,
  medicineWords,
  resolvePrescriptionMedicineId,
} from "./pharmacy-medicine-match.helpers.ts";

/**
 * "I am unable to save this record": Prescription Pad refused to save with
 * "Match all medicines to pharmacy master before save (1 unresolved)". The line
 * read "Sotret Capsule 20mg"; the master holds "Sotret 20mg Capsule".
 */

// As the pharmacy master returns them (names already carry strength and form).
const MASTER = [
  { name: "Sotret 10mg Capsule", strength: "10mg" },
  { name: "Sotret 20mg Capsule", strength: "20mg" },
  { name: "Adaferin 0.1% Gel", strength: "0.1% w/w" },
  { name: "Paracetamol", strength: "500mg" },
];

describe("matching a prescription line to the pharmacy master", () => {
  test("the reported line matches its master medicine, whatever the word order", () => {
    assert.equal(findPharmacyMedicine("Sotret Capsule 20mg", MASTER)?.name, "Sotret 20mg Capsule");
    assert.equal(findPharmacyMedicine("Cap Sotret 20 mg", MASTER)?.name, "Sotret 20mg Capsule");
    assert.equal(findPharmacyMedicine("Sotret 10mg Capsule", MASTER)?.name, "Sotret 10mg Capsule");
  });

  test("the strength still has to agree", () => {
    assert.equal(findPharmacyMedicine("Sotret Capsule 30mg", MASTER), null);
  });

  test("exact matches behave as before", () => {
    assert.equal(findPharmacyMedicine("Paracetamol 500mg", MASTER)?.name, "Paracetamol");
    assert.equal(findPharmacyMedicine("paracetamol", MASTER)?.name, "Paracetamol");
    assert.equal(findPharmacyMedicine("Adaferin 0.1% Gel", MASTER)?.name, "Adaferin 0.1% Gel");
  });

  test("a medicine that is not in the master is still refused", () => {
    assert.equal(findPharmacyMedicine("Tab. XYZ 1 OD", MASTER), null);
    assert.equal(findPharmacyMedicine("", MASTER), null);
  });

  test("form words are set aside, strengths are kept together", () => {
    assert.deepEqual(medicineWords("Tab. Sotret 20 mg Capsule"), ["sotret", "20mg"]);
    assert.deepEqual(medicineWords("Adaferin 0.1% Gel"), ["adaferin", "0.1%"]);
  });
});

describe("renaming a line to the master name", () => {
  /*
   * Found while verifying: typing "Cap Sotret 20mg 1-0-1" parsed to medication
   * "Sotret" + dosage "20mg", and renaming by the bare name picked "Sotret 10mg
   * Capsule" — the wrong strength. The rename must use name and strength, and
   * must never guess.
   */
  test("name plus strength picks the right strength", () => {
    assert.equal(findExactPharmacyMedicine("Sotret 20mg", MASTER)?.name, "Sotret 20mg Capsule");
    assert.equal(findExactPharmacyMedicine("Sotret 10mg", MASTER)?.name, "Sotret 10mg Capsule");
    assert.equal(findExactPharmacyMedicine("Sotret Capsule 20mg", MASTER)?.name, "Sotret 20mg Capsule");
  });

  test("a bare name that fits several strengths is not renamed", () => {
    assert.equal(findExactPharmacyMedicine("Sotret", MASTER), null);
    assert.equal(findExactPharmacyMedicine("Sotret ", MASTER), null);
  });

  test("a strength that is not in the master is not renamed", () => {
    assert.equal(findExactPharmacyMedicine("Sotret 30mg", MASTER), null);
  });
});

describe("linking a saved line to its pharmacy medicine", () => {
  // The pharmacy dispenses against the saved id, so the link must never guess.
  const CATALOGUE = MASTER.map((med, index) => ({ ...med, id: `med-${index + 1}` }));

  test("the master name the pad renames the line to links to that medicine", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Sotret 20mg Capsule" }, CATALOGUE), "med-2");
    assert.equal(resolvePrescriptionMedicineId({ medication: " Adaferin 0.1% Gel " }, CATALOGUE), "med-3");
  });

  test("the dosage column settles which strength a bare name means", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Sotret", dosage: "10mg" }, CATALOGUE), "med-1");
    assert.equal(resolvePrescriptionMedicineId({ medication: "Paracetamol", dosage: "500mg" }, CATALOGUE), "med-4");
  });

  test("a line carrying one master's own name links to it unless the dosage says another strength", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Paracetamol" }, CATALOGUE), "med-4");
    assert.equal(resolvePrescriptionMedicineId({ medication: "Paracetamol", dosage: "1 tab" }, CATALOGUE), "med-4");
    assert.equal(resolvePrescriptionMedicineId({ medication: "Paracetamol", dosage: "650 mg" }, CATALOGUE), undefined);
  });

  test("an ambiguous or unknown line is sent without an id", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Sotret" }, CATALOGUE), undefined);
    assert.equal(resolvePrescriptionMedicineId({ medication: "Sotret", dosage: "1-0-1" }, CATALOGUE), undefined);
    assert.equal(resolvePrescriptionMedicineId({ medication: "Tab. XYZ" }, CATALOGUE), undefined);
    assert.equal(resolvePrescriptionMedicineId({ medication: "  " , medicineId: "med-1" }, CATALOGUE), undefined);
  });

  test("a link made when the medicine was picked stands while the line names it", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Sotret", medicineId: "med-2" }, CATALOGUE), "med-2");
  });

  test("a link to a different medicine than the line names is dropped", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Adaferin", medicineId: "med-2" }, CATALOGUE), undefined);
  });

  test("a link outside the loaded catalogue is left for the server to check", () => {
    assert.equal(resolvePrescriptionMedicineId({ medication: "Rare Drug", medicineId: "med-99" }, CATALOGUE), "med-99");
    assert.equal(resolvePrescriptionMedicineId({ medication: "Rare Drug", medicineId: "med-99" }, []), "med-99");
  });
});

describe("the refusal names the lines", () => {
  test("one line", () => {
    assert.equal(
      describeUnmatchedMedicines(["Tab. XYZ 1 OD"]),
      '"Tab. XYZ 1 OD" is not in the pharmacy master. Pick a listed medicine for it, or ask the pharmacy to add it, before saving.',
    );
  });

  test("several lines", () => {
    assert.match(describeUnmatchedMedicines(["A", "B"]), /^2 medicines are not in the pharmacy master: "A", "B"\./);
  });
});

// The Prescription Pad page was removed (27-10-2026); Quick Prescribe remains.
test("the prescribing screen uses the shared matcher and message", () => {
  const source = fs.readFileSync(path.join(import.meta.dirname, "QuickPrescribePage.tsx"), "utf8");
  assert.ok(source.includes("return findPharmacyMedicine(value, medicationDB);"));
  assert.ok(source.includes("describeUnmatchedMedicines("));
  assert.ok(!source.includes("Match all medicines to pharmacy master before save"));
  assert.ok(source.includes("medicineId: resolvePrescriptionMedicineId("));
});
