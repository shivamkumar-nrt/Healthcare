import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("suppliers quick view guards invalid dates and wraps long business detail text", () => {
  const filePath = path.join(import.meta.dirname, "SuppliersPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /if \(!normalized\) \{\s*return "—";/);
  assert.match(source, /Number\.isNaN\(parsed\.getTime\(\)\)/);
  assert.match(source, /overflow-wrap:anywhere/);
  assert.match(source, /item\.value \|\| "—"/);
});

test("suppliers page export action calls the pharmacy export service", () => {
  const filePath = path.join(import.meta.dirname, "SuppliersPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /pharmacyService\.exportSuppliers/);
  assert.match(source, /toast\.success\("Suppliers exported!"\)/);
  assert.match(source, /status: statusFilter/);
});
