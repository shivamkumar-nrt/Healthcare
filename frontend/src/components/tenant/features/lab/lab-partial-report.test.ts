import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("each test can be verified on its own, sending an interim report", () => {
  const page = read("./ResultEntryPage.tsx");
  // Per-test Verify: save what is typed, then verify just this test.
  assert.match(page, /labService\.verifyResults\(o\.id, \[test\.testId\]\)/);
  // A verified test is locked and badged.
  assert.match(page, /readOnly=\{rs === "Delivered" \|\| rs === "Verified" \|\| testVerified \|\| outsideReport\}/);
  assert.match(page, /<CheckCircle className="w-3 h-3" \/> Verified/);
  // The order reads "Interim" while some tests are verified and others run.
  assert.match(page, /return "Interim";/);
  assert.match(page, /interim report \(\$\{done\} of \$\{verified\.tests\.length\} tests\) sent/);

  const service = read("../../../../services/lab.service.ts");
  assert.match(service, /verifyResults\(orderId: string, testIds\?: string\[\]\)/);
  assert.match(service, /verifiedAt\?: string \| null;/);
});
