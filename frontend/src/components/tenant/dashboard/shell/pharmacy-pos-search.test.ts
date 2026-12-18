import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const shellRoot = import.meta.dirname;
const srcRoot = path.resolve(shellRoot, "../../../../..");

const posSource = fs.readFileSync(
  path.join(shellRoot, "PharmacyPOS.tsx"),
  "utf8",
);
const paginationSource = fs.readFileSync(
  path.join(
    srcRoot,
    "../backend/src/modules-tenant/pharmacy/pharmacy.pagination.ts",
  ),
  "utf8",
);

/**
 * The counter used to load one page of the catalogue and filter that array, so
 * any SKU past the hundredth was unreachable — and unreachable silently, since
 * a row that is not in the array looks exactly like a row that does not exist.
 * These are contract tests: they pin the wiring that stops it coming back.
 */
describe("the counter searches the whole catalogue", () => {
  test("typing sends a search to the server", () => {
    assert.match(
      posSource,
      /pharmacyService\.listMedicines\(\{\s*search: query,/,
    );
  });

  test("the request is debounced and guarded against an out-of-order reply", () => {
    assert.match(posSource, /COUNTER_SEARCH_DEBOUNCE_MS/);
    assert.match(posSource, /window\.clearTimeout\(timeoutId\)/);
    // `active` is flipped by the cleanup, so a slow early response cannot
    // overwrite the results of a later, narrower query.
    assert.match(posSource, /if \(!active\) return;\s*setSearchResults\(/);
  });

  test("the product list is no longer a hand-rolled filter over one page", () => {
    assert.match(posSource, /buildCounterResults\(\{/);
    assert.doesNotMatch(posSource, /m\.name\.toLowerCase\(\)\.includes\(q\)/);
  });

  test("rows found by searching join the catalogue the cart reads from", () => {
    assert.match(posSource, /setMedicinesData\(\(current\) =>\s*mergeMedicines\(/);
  });

  test("a scan that misses locally asks the server before calling it dead", () => {
    const scanBlock = posSource.slice(
      posSource.indexOf("if (scan.scanned)"),
      posSource.indexOf("const action = resolveShortcut"),
    );
    assert.match(scanBlock, /pharmacyService\.listMedicines\(/);
    // The error still fires, but only once the server has also come up empty.
    assert.ok(
      scanBlock.indexOf("pharmacyService.listMedicines(") <
        scanBlock.indexOf("No medicine matches barcode"),
      "the barcode lookup must happen before the failure toast",
    );
  });

  test("prescription fill looks up items missing from the loaded page", () => {
    const fillBlock = posSource.slice(
      posSource.indexOf("const fillFromPrescription"),
      posSource.indexOf("const pendingRxCount"),
    );
    assert.match(fillBlock, /const missing = rx\.items\.filter\(/);
    assert.match(fillBlock, /Promise\.allSettled\(/);
    // Resolution must run against the widened catalogue, not the stale state.
    assert.match(fillBlock, /resolveRxMedicine\(item, catalogue\)/);
  });

  test("the search box advertises what it can now find", () => {
    assert.match(posSource, /Search name, salt, code or scan barcode/);
  });
});

describe("the API can answer what §14.1 asks for", () => {
  test("brand, salt and short-code are all searchable columns", () => {
    const block = paginationSource.slice(
      paginationSource.indexOf("PHARMACY_MEDICINE_PAGINATION_CONFIG"),
      paginationSource.indexOf("PHARMACY_SUPPLIER_PAGINATION_CONFIG"),
    );
    const searchable = block.slice(
      block.indexOf("searchableColumns"),
      block.indexOf("filterableColumns"),
    );
    for (const column of ["name", "code", "genericName", "composition"]) {
      assert.match(
        searchable,
        new RegExp(`'${column}'`),
        `${column} must be searchable`,
      );
    }
  });
});
