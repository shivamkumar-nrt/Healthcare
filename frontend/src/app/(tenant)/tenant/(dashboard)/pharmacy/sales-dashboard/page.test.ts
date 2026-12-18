import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("pharmacy sales dashboard route uses the themed page component", () => {
  const filePath = path.join(import.meta.dirname, "page.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /<SalesDashboardPage \/>/);
});
