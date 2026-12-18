import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("pharmacy warehouses route uses the themed list page", () => {
  const routePath = path.join(import.meta.dirname, "page.tsx");
  const source = fs.readFileSync(routePath, "utf8");

  assert.match(source, /WarehousesPage/);
  assert.match(source, /title: "Warehouses"/);
});
