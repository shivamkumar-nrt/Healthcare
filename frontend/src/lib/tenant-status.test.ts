import assert from "node:assert/strict";
import { test } from "node:test";

import { TENANT_STATUS_FILTER_OPTIONS, tenantStatusLabel } from "./tenant-status";

test("status filter offers the real backend statuses and no Trial", () => {
  const values = TENANT_STATUS_FILTER_OPTIONS.map((option) => option.value);
  assert.ok(!values.includes("trial" as never));
  for (const expected of [
    "active",
    "pending_payment",
    "payment_review",
    "pending_plan_selection",
    "suspended",
    "inactive",
    "deleted",
  ]) {
    assert.ok(values.includes(expected as never), expected);
  }
});

test("labels read as words, not snake_case", () => {
  assert.equal(tenantStatusLabel("pending_payment"), "Pending payment");
  assert.equal(tenantStatusLabel("some_new_state"), "Some new state");
  assert.equal(tenantStatusLabel(""), "Inactive");
});
