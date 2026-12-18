import assert from "node:assert/strict";
import test from "node:test";

import { batchCorrectionPayload, describeBatchCorrection } from "./batchCorrection";

const batch = { id: "B1", batchNo: "B24O5", expiryDate: "2027-06-30" };
const form = { batchNo: "B24O5", expiryDate: "2027-06-30", mfgDate: "", reasonCode: "Typing error at purchase", notes: "" };

test("only what changed is sent", () => {
  const result = batchCorrectionPayload(batch, { ...form, batchNo: " B2405 " });
  assert.deepEqual(result, {
    ok: true,
    payload: { batchId: "B1", reasonCode: "Typing error at purchase", batchNo: "B2405" },
  });
});

test("an expiry change is sent as a date", () => {
  const result = batchCorrectionPayload(batch, { ...form, expiryDate: "2027-12-31" });
  assert.equal(result.ok && result.payload.expiryDate, "2027-12-31");
});

test("nothing changed, no reason, or Other without a note is refused", () => {
  assert.match(String(!batchCorrectionPayload(batch, form).ok && (batchCorrectionPayload(batch, form) as { reason: string }).reason), /Change the batch number/);
  const noReason = batchCorrectionPayload(batch, { ...form, batchNo: "X", reasonCode: "" });
  assert.equal(noReason.ok, false);
  const other = batchCorrectionPayload(batch, { ...form, batchNo: "X", reasonCode: "Other" });
  assert.equal(other.ok, false);
  const empty = batchCorrectionPayload(batch, { ...form, batchNo: "  " });
  assert.equal(empty.ok, false);
});

test("a correction is described part by part", () => {
  const parts = describeBatchCorrection(
    {
      oldBatchNo: "B24O5",
      newBatchNo: "B2405",
      oldExpiryDate: "2027-06-30",
      newExpiryDate: "2027-12-31",
      oldMfgDate: null,
      newMfgDate: null,
    },
    (value) => String(value),
  );
  assert.deepEqual(parts, ["Batch B24O5 → B2405", "Expiry 2027-06-30 → 2027-12-31"]);
});
