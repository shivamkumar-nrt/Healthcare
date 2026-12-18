import assert from "node:assert/strict";
import test from "node:test";

import { adjustmentReasonError, adjustmentSavedMessage, approveBlock } from "./stockAdjustmentRequest";

test("a reason comes from the list, and Other needs a note", () => {
  assert.equal(adjustmentReasonError("Breakage", ""), null);
  assert.equal(adjustmentReasonError("", ""), "Choose a reason.");
  assert.equal(adjustmentReasonError("Lost it", ""), "Choose a reason.");
  assert.match(adjustmentReasonError("Other", "  ") ?? "", /note is needed/);
  assert.equal(adjustmentReasonError("Other", "Spilled syrup"), null);
});

test("the saved message says whether stock moved", () => {
  assert.equal(adjustmentSavedMessage({ code: "ADJ-000001", status: "Approved" }), "Stock adjusted (ADJ-000001).");
  assert.match(adjustmentSavedMessage({ code: "ADJ-000002", status: "Pending" }), /sent for approval/);
});

test("the requester cannot approve their own unless they are the only stock manager", () => {
  const request = { requestedByUserId: "u1", status: "Pending" as const };
  assert.match(approveBlock(request, { userId: "u1", canStock: true, selfApproval: false }) ?? "", /another stock manager/);
  assert.equal(approveBlock(request, { userId: "u1", canStock: true, selfApproval: true }), null);
  assert.equal(approveBlock(request, { userId: "u2", canStock: true, selfApproval: false }), null);
  assert.match(approveBlock(request, { userId: "u2", canStock: false, selfApproval: false }) ?? "", /Manage stock/);
  assert.match(approveBlock({ ...request, status: "Approved" }, { userId: "u2", canStock: true, selfApproval: false }) ?? "", /Already approved/);
});
