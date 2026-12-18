import assert from "node:assert/strict";
import test from "node:test";

import { movementDelta, movementLocation, normaliseTrace, pickBatch } from "./batchTracking";

/**
 * Batch tracking is a recall tool: it must open the batch that was asked for
 * and no other, and read the trace without falling over on a partial answer.
 */

const batch = (batchNo: string, medicineName = "Paracetamol 500") => ({ batchNo, medicineName });

test("a single result opens by itself", () => {
  assert.equal(pickBatch([batch("B-100")], "para")?.batchNo, "B-100");
});

test("an exact batch number opens among partial matches, ignoring case and spaces", () => {
  const rows = [batch("B-1001"), batch("B-100"), batch("XB-100")];
  assert.equal(pickBatch(rows, " b-100 ")?.batchNo, "B-100");
});

test("nothing opens when the choice is the operator's", () => {
  assert.equal(pickBatch([batch("B-1001"), batch("B-1002")], "B-100"), null);
  // The same number under two items: guessing would show the wrong recall.
  assert.equal(pickBatch([batch("B-100"), batch("B-100", "Cetirizine")], "B-100"), null);
  assert.equal(pickBatch([batch("B-1"), batch("B-2")], "  "), null);
  assert.equal(pickBatch([], "B-1"), null);
});

test("a movement is signed by the balance it moved", () => {
  assert.equal(movementDelta({ quantity: 10, previousStock: 5, newStock: 15 }), 10);
  assert.equal(movementDelta({ quantity: 4, previousStock: 15, newStock: 11 }), -4);
  assert.equal(
    movementDelta({ quantity: 3, previousStock: Number.NaN, newStock: Number.NaN }),
    3,
  );
});

test("a movement's location is the counter, else the warehouse", () => {
  assert.equal(movementLocation({ pharmacyName: "Main counter", warehouseName: null }), "Main counter");
  assert.equal(movementLocation({ pharmacyName: null, warehouseName: "Central store" }), "Central store");
  assert.equal(movementLocation({ pharmacyName: null, warehouseName: null }), "—");
});

test("the trace is read with numbers as numbers and missing lists as empty", () => {
  const trace = normaliseTrace({
    batches: [],
    patients: [
      {
        saleId: "s1",
        invoiceNumber: "INV-1",
        soldOn: "2026-09-01",
        patientId: null,
        patientName: "A Patient",
        mobile: "9800000000",
        qty: "2",
      },
      null,
    ],
    summary: { dispensedToPatients: "2", consumedInternally: 0, stillOnHand: "8" },
  });
  assert.ok(trace);
  assert.equal(trace.patients.length, 1);
  assert.equal(trace.patients[0].qty, 2);
  assert.equal(trace.patients[0].patientId, null);
  assert.deepEqual(trace.internalUse, []);
  assert.deepEqual(trace.summary, { dispensedToPatients: 2, consumedInternally: 0, stillOnHand: 8 });
});

test("without the server's totals the trace adds up its own lines", () => {
  const trace = normaliseTrace({
    patients: [{ saleId: "s1", qty: 2 }, { saleId: "s2", qty: 3 }],
    internalUse: [{ consumptionId: "c1", departmentStore: "Laser room", qty: 1 }],
  });
  assert.ok(trace);
  assert.deepEqual(trace.summary, { dispensedToPatients: 5, consumedInternally: 1, stillOnHand: 0 });
  assert.equal(trace.internalUse[0].departmentStore, "Laser room");
});

test("no answer is null, not an empty trace", () => {
  assert.equal(normaliseTrace(null), null);
  assert.equal(normaliseTrace("oops"), null);
});
