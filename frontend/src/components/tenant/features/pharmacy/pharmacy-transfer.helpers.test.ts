import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildPharmacyTransferPlan } from "./pharmacy-transfer.helpers.ts";

const medicineA = { id: "med-a", name: "Paracetamol", code: "MED-A" };
const medicineB = { id: "med-b", name: "Cetirizine", code: "MED-B" };

const destinations = [
  { id: "pharmacy-1", name: "Main Pharmacy", warehouseId: "warehouse-1" },
  { id: "pharmacy-2", name: "OPD Pharmacy", warehouseId: "warehouse-1" },
  { id: "pharmacy-3", name: "IPD Pharmacy", warehouseId: "warehouse-2" },
];

describe("pharmacy transfer planning", () => {
  test("infers source warehouse from destination pharmacy and groups required quantity", () => {
    const plan = buildPharmacyTransferPlan({
      sourceMode: "warehouse",
      medicines: [medicineA],
      destinations,
      destinationPharmacyIds: ["pharmacy-1", "pharmacy-2"],
      quantity: 10,
      balances: [
        {
          medicineId: "med-a",
          locationType: "warehouse",
          warehouseId: "warehouse-1",
          pharmacyId: null,
          stockQty: 25,
        },
      ],
    });

    assert.equal(plan.rejectedTransfers.length, 0);
    assert.equal(plan.validTransfers.length, 2);
    assert.deepEqual(
      plan.validTransfers.map((transfer) => transfer.sourceWarehouseId),
      ["warehouse-1", "warehouse-1"],
    );
  });

  test("rejects grouped warehouse transfers when total destination demand exceeds source stock", () => {
    const plan = buildPharmacyTransferPlan({
      sourceMode: "warehouse",
      medicines: [medicineA],
      destinations,
      destinationPharmacyIds: ["pharmacy-1", "pharmacy-2"],
      quantity: 10,
      balances: [
        {
          medicineId: "med-a",
          locationType: "warehouse",
          warehouseId: "warehouse-1",
          pharmacyId: null,
          stockQty: 15,
        },
      ],
    });

    assert.equal(plan.validTransfers.length, 0);
    assert.equal(plan.rejectedTransfers.length, 2);
    assert.match(plan.rejectedTransfers[0].reason, /required 20/);
  });

  test("validates pharmacy source stock for pharmacy-to-pharmacy transfers", () => {
    const plan = buildPharmacyTransferPlan({
      sourceMode: "pharmacy",
      medicines: [medicineA],
      destinations,
      sourcePharmacyId: "source-pharmacy",
      destinationPharmacyIds: ["pharmacy-1", "pharmacy-2"],
      quantity: 2,
      balances: [
        {
          medicineId: "med-a",
          locationType: "pharmacy",
          warehouseId: null,
          pharmacyId: "source-pharmacy",
          stockQty: 3,
        },
      ],
    });

    assert.equal(plan.validTransfers.length, 0);
    assert.equal(plan.rejectedTransfers.length, 2);
    assert.match(plan.rejectedTransfers[0].reason, /required 4/);
  });

  test("keeps transferable remainder when some medicines are short on stock", () => {
    const plan = buildPharmacyTransferPlan({
      sourceMode: "warehouse",
      medicines: [medicineA, medicineB],
      destinations,
      destinationPharmacyIds: ["pharmacy-1"],
      quantity: 5,
      balances: [
        {
          medicineId: "med-a",
          locationType: "warehouse",
          warehouseId: "warehouse-1",
          pharmacyId: null,
          stockQty: 5,
        },
        {
          medicineId: "med-b",
          locationType: "warehouse",
          warehouseId: "warehouse-1",
          pharmacyId: null,
          stockQty: 2,
        },
      ],
    });

    assert.deepEqual(
      plan.validTransfers.map((transfer) => transfer.medicineId),
      ["med-a"],
    );
    assert.deepEqual(
      plan.rejectedTransfers.map((transfer) => transfer.medicineId),
      ["med-b"],
    );
  });
});
