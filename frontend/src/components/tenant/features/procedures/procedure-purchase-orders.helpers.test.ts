import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ProcedureInventoryPurchaseOrder } from "@/services/procedure-inventory.service";
import {
  buildReceivePurchaseOrderDefaultValues,
  buildReceivePurchaseOrderPayload,
  canCancelProcedurePurchaseOrder,
  canPlaceProcedurePurchaseOrder,
  canReceiveProcedurePurchaseOrder,
  receivePurchaseOrderSchema,
} from "./procedure-purchase-orders.helpers.ts";

const order = {
  id: "po-1",
  code: "PPO-000001",
  status: "Partially Received",
  items: [
    {
      id: "line-1",
      consumableId: "consumable-1",
      consumableName: "Gauze",
      qty: 10,
      receivedQty: 3,
      unitPrice: 10,
      gstPercent: 0,
      amount: 100,
    },
    {
      id: "line-2",
      consumableId: "consumable-2",
      consumableName: "Syringe",
      qty: 5,
      receivedQty: 5,
      unitPrice: 8,
      gstPercent: 0,
      amount: 40,
    },
  ],
} as ProcedureInventoryPurchaseOrder;

describe("procedure purchase order helpers", () => {
  it("maps status actions to the expected lifecycle", () => {
    assert.equal(canPlaceProcedurePurchaseOrder("Draft"), true);
    assert.equal(canPlaceProcedurePurchaseOrder("Ordered"), false);
    assert.equal(canReceiveProcedurePurchaseOrder("Ordered"), true);
    assert.equal(canReceiveProcedurePurchaseOrder("Partially Received"), true);
    assert.equal(canReceiveProcedurePurchaseOrder("Received"), false);
    assert.equal(canCancelProcedurePurchaseOrder("Draft"), true);
    assert.equal(canCancelProcedurePurchaseOrder("Received"), false);
    assert.equal(canCancelProcedurePurchaseOrder("Cancelled"), false);
  });

  it("defaults receive quantities to remaining ordered quantities", () => {
    const values = buildReceivePurchaseOrderDefaultValues(order);

    assert.equal(values.items[0].receivedQty, "7");
    assert.equal(values.items[0].maxReceivableQty, 7);
    assert.equal(values.items[1].receivedQty, "0");
    assert.equal(values.items[1].maxReceivableQty, 0);
  });

  it("filters zero receive quantities before sending the API payload", () => {
    const payload = buildReceivePurchaseOrderPayload({
      receivedDate: "2026-05-08",
      items: [
        { itemId: "line-1", receivedQty: "7", maxReceivableQty: 7 },
        { itemId: "line-2", receivedQty: "0", maxReceivableQty: 0 },
      ],
    });

    assert.deepEqual(payload, {
      receivedDate: "2026-05-08",
      items: [{ itemId: "line-1", receivedQty: 7 }],
    });
  });

  it("rejects receive submissions that exceed the remaining quantity", () => {
    const result = receivePurchaseOrderSchema.safeParse({
      receivedDate: "2026-05-08",
      items: [{ itemId: "line-1", receivedQty: "8", maxReceivableQty: 7 }],
    });

    assert.equal(result.success, false);
  });
});
