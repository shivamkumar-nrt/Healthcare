import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  describeSubstitution,
  dispenseStatusBadgeClass,
  summarisePrescriptionFulfilment,
} from "./prescription-fulfilment.helpers";

type Fulfilment = Parameters<typeof summarisePrescriptionFulfilment>[0];
type Line = Fulfilment["lines"][number];

function line(overrides: Partial<Line> = {}): Line {
  return {
    id: "line-1",
    medication: "Sotret 20mg Capsule",
    dosage: "20mg",
    frequency: "OD",
    duration: "30 days",
    instructions: null,
    type: "Capsule",
    matchedMedicineId: "med-1",
    matchedMedicineCode: "MED-1",
    matchedMedicineName: "Sotret 20mg Capsule",
    prescribedQty: 30,
    dispensedQty: 10,
    returnedQty: 0,
    pendingQty: 20,
    refillsAuthorised: 0,
    refillsRemaining: 0,
    refillValidUntil: null,
    allergyFlags: [],
    ...overrides,
  };
}

describe("what the doctor reads per prescription line", () => {
  test("a stocked line says how much went out of how much was prescribed", () => {
    const { lines } = summarisePrescriptionFulfilment({ lines: [line()], sales: [] });
    assert.equal(lines[0].progress, "Dispensed 10 of 30");
    assert.equal(lines[0].notStocked, false);
    assert.equal(lines[0].refills, null);
  });

  test("returns are named, the count is already net of them", () => {
    const { lines } = summarisePrescriptionFulfilment({
      lines: [line({ dispensedQty: 8, returnedQty: 2 })],
      sales: [],
    });
    assert.equal(lines[0].progress, "Dispensed 8 of 30 · 2 returned");
  });

  test("a line with no pharmacy medicine is not stocked, not 'dispensed 0'", () => {
    const { lines } = summarisePrescriptionFulfilment({
      lines: [line({ matchedMedicineId: null, matchedMedicineName: null, dispensedQty: 0 })],
      sales: [],
    });
    assert.equal(lines[0].notStocked, true);
    assert.equal(lines[0].progress, "Not stocked at our pharmacy");
  });

  test("refills left are shown only when refills were authorised", () => {
    const { lines } = summarisePrescriptionFulfilment({
      lines: [
        line({ refillsAuthorised: 3, refillsRemaining: 2 }),
        line({ id: "line-2", refillsAuthorised: 1, refillsRemaining: 1 }),
      ],
      sales: [],
    });
    assert.equal(lines[0].refills, "2 of 3 refills left");
    assert.equal(lines[1].refills, "1 of 1 refill left");
  });
});

describe("substitutions", () => {
  const sale = (items: Fulfilment["sales"][number]["items"]) => ({
    saleId: "sale-1",
    code: "S-1",
    invoiceNumber: null,
    date: "2026-09-20",
    items,
  });

  test("the note reads 'given as X for Y'", () => {
    assert.equal(
      describeSubstitution({ medicineName: "Isotroin 20mg", substitutedForName: "Sotret 20mg Capsule" }),
      "Given as Isotroin 20mg for Sotret 20mg Capsule",
    );
    assert.equal(describeSubstitution({ medicineName: "Isotroin 20mg", substitutedForName: null }), null);
  });

  test("a substitution sits under the line it replaced", () => {
    const { lines, otherSubstitutions } = summarisePrescriptionFulfilment({
      lines: [line(), line({ id: "line-2", medication: "Paracetamol", matchedMedicineName: "Paracetamol 500mg" })],
      sales: [
        sale([
          { medicineName: "Isotroin 20mg", strength: "20mg", qty: 10, returnedQty: 0, substitutedForName: "sotret 20mg capsule" },
          { medicineName: "Paracetamol 500mg", strength: "500mg", qty: 10, returnedQty: 0, substitutedForName: null },
        ]),
      ],
    });
    assert.deepEqual(lines[0].substitutions, ["Given as Isotroin 20mg for sotret 20mg capsule"]);
    assert.deepEqual(lines[1].substitutions, []);
    assert.deepEqual(otherSubstitutions, []);
  });

  test("a substitution no line claims is still listed", () => {
    const { lines, otherSubstitutions } = summarisePrescriptionFulfilment({
      lines: [line()],
      sales: [
        sale([{ medicineName: "Crocin", strength: null, qty: 5, returnedQty: 0, substitutedForName: "Dolo 650" }]),
      ],
    });
    assert.deepEqual(lines[0].substitutions, []);
    assert.deepEqual(otherSubstitutions, ["Given as Crocin for Dolo 650"]);
  });
});

test("each dispense status has its own badge colour", () => {
  assert.match(dispenseStatusBadgeClass("Dispensed"), /green/);
  assert.match(dispenseStatusBadgeClass("Partially Dispensed"), /amber/);
  assert.match(dispenseStatusBadgeClass("Pending"), /gray/);
});
