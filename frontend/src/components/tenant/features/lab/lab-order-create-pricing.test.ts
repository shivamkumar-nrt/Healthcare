import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const source = readFileSync(
  join(process.cwd(), "src/components/tenant/features/lab/CreateLabOrderPage.tsx"),
  "utf8",
);

test("lab order create summary prices are derived from current watched tests", () => {
  assert.match(source, /const selectedTests = \(watchedTests \?\? \[\]\)/);
  assert.match(source, /const subtotal = selectedTests\.reduce/);
  assert.doesNotMatch(source, /const selectedTests = useMemo/);
});
