import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const formSource = readFileSync(
  path.join(import.meta.dirname, "AppointmentBookingForm.tsx"),
  "utf8",
);

test("edit appointment slot button selection compares normalized time values", () => {
  assert.match(formSource, /const normalizedValue = normalizeSlotTime\(value\)/);
  assert.match(
    formSource,
    /normalizedValue === normalizeSlotTime\(slot\.time\)/,
  );
  assert.match(
    formSource,
    /form\.setValue\("time", normalizeSlotTime\(value\)/,
  );
});

test("edit appointment restores the preserved slot after availability loads", () => {
  assert.match(
    formSource,
    /const preservedSlot = getSelectedAvailableSlot\(\s*availableSlots,\s*preservedInitialTime \?\? ""/,
  );
  assert.match(formSource, /form\.setValue\("time", preservedSlot\.time/);
});
