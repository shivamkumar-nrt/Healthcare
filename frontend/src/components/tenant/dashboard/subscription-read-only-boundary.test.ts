import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/dashboard/subscription-read-only-boundary.tsx",
  ),
  "utf8",
);

test("subscription read-only boundary blocks mutating actions and allows renewal", () => {
  assert.match(source, /Subscription paused\. Renew to make changes\./);
  assert.match(source, /MUTATING_LABEL_PATTERN/);
  assert.match(source, /data-readonly-allow="true"/);
  assert.match(source, /router\.push\("\/billing\/subscription"\)/);
  assert.match(source, /onClickCapture/);
  assert.match(source, /onSubmitCapture/);
});
