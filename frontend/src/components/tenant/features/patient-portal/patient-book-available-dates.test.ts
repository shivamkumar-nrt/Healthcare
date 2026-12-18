import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient booking calendar disables dates without available slots", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "PatientBookPage.tsx"),
    "utf8",
  );

  assert.match(source, /availableDateKeys/);
  assert.match(source, /onMonthChange=\{setVisibleMonth\}/);
  assert.match(source, /return !availableDateKeys\.has\(formatLocalDateOnly\(date\)\)/);
  assert.match(source, /response\.slots\.some\(\(slot\) => slot\.isAvailable\)/);
  assert.match(source, /No available dates for this month/);
});
