import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("warehouse create route uses the shared warehouse form page", () => {
  const routePath = path.join(import.meta.dirname, "page.tsx");
  const source = fs.readFileSync(routePath, "utf8");

  assert.match(source, /WarehouseFormPage/);
});
