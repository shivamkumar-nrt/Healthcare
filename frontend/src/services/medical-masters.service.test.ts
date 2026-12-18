import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("medical masters service supports procedure checklist endpoints", () => {
  const servicePath = path.join(import.meta.dirname, "medical-masters.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /"pre-op-checklists"/);
  assert.match(source, /"post-op-instructions"/);
});
