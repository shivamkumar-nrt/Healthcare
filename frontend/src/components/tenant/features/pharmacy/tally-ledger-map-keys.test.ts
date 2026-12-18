import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The ledger editor must edit ledgers the exporter reads.
 *
 * Three of its fields did not: it bound `roundOffLedger`, `advanceLedger` and
 * `supplierLedgerGroup` against an API whose map is keyed `roundOff`,
 * `patientAdvanceLedger` and `sundryCreditorsGroup`. Those fields rendered
 * blank, and saving them stored keys nothing ever read — the map accepts
 * unknown keys, the save returned 200, and the Tally export quietly kept using
 * the defaults. An accountant could point "Round off" at their own ledger, see
 * it save, and get a file that ignored them.
 *
 * Nothing catches that at runtime, by design: the map is deliberately open so
 * a tenant can carry extra keys. So the closed set is asserted here instead,
 * read from the backend's own interface rather than a copy of it.
 */
const FEATURE_DIR = import.meta.dirname;
const SRC = path.resolve(FEATURE_DIR, "../../../..");

const BACKEND_TALLY = fs.readFileSync(
  path.resolve(
    SRC,
    "../../backend/src/modules-tenant/pharmacy/pharmacy.tally.ts",
  ),
  "utf8",
);

/** The keys of `TallyLedgerMap`, as the API declares them. */
const API_KEYS = (() => {
  const at = BACKEND_TALLY.indexOf("export interface TallyLedgerMap {");
  assert.notEqual(at, -1, "TallyLedgerMap is gone from the API");
  const block = BACKEND_TALLY.slice(at, BACKEND_TALLY.indexOf("\n}", at));
  return new Set(
    [...block.matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*)[?]?:/gm)].map(
      (match) => match[1],
    ),
  );
})();

/** The keys the editor binds its inputs to. */
const EDITOR_KEYS = (() => {
  const source = fs.readFileSync(
    path.join(FEATURE_DIR, "TallyLedgerMapPage.tsx"),
    "utf8",
  );
  const at = source.indexOf("const LEDGER_GROUPS");
  assert.notEqual(at, -1, "the editor no longer declares its field groups");
  const block = source.slice(at, source.indexOf("\n];", at));
  return [...block.matchAll(/\{ key: "([a-zA-Z0-9]+)", label: "([^"]+)" \}/g)].map(
    (match) => ({ key: match[1], label: match[2] }),
  );
})();

describe("both sides parse, so the comparison below means something", () => {
  test("the API declares a full ledger map", () => {
    assert.ok(API_KEYS.size >= 15, `parsed only ${API_KEYS.size} API keys`);
    assert.ok(API_KEYS.has("roundOff"));
    assert.ok(API_KEYS.has("discountLedger"));
  });

  test("the editor declares fields", () => {
    assert.ok(
      EDITOR_KEYS.length >= 15,
      `parsed only ${EDITOR_KEYS.length} editor fields`,
    );
  });
});

describe("every field in the ledger editor edits a real ledger", () => {
  for (const field of EDITOR_KEYS) {
    test(`"${field.label}" binds a key the API knows`, () => {
      assert.ok(
        API_KEYS.has(field.key),
        `the editor writes "${field.key}", which the API's TallyLedgerMap has no field for — it will save and be ignored`,
      );
    });
  }
});

describe("the ledgers the export depends on are all editable", () => {
  /**
   * Keys the editor deliberately does not offer as a plain text box.
   *
   * `salesByRate` is a per-rate map with its own section on the page, not a
   * single field. Listed rather than filtered by shape, so a key that stops
   * being special has to be dealt with instead of silently dropping off.
   */
  const NOT_A_TEXT_FIELD = new Set(["salesByRate"]);

  const bound = new Set(EDITOR_KEYS.map((field) => field.key));

  for (const key of API_KEYS) {
    if (NOT_A_TEXT_FIELD.has(key)) continue;
    test(`${key} can be pointed at the clinic's own ledger`, () => {
      assert.ok(
        bound.has(key),
        `the export posts to "${key}" but nothing on the page can change it, so it is stuck on the default`,
      );
    });
  }
});
