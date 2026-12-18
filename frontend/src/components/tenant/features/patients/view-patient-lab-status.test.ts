import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient detail lab report tab supports order lifecycle statuses", () => {
  const filePath = path.join(import.meta.dirname, "ViewPatientPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /getLabStatusBadgeClass/);
  assert.match(source, /sample collected/);
  assert.match(source, /processing/);
  assert.match(source, /cancelled/);
});
