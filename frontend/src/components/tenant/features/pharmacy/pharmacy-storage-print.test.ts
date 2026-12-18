import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  PharmacyPickingSheet,
  PharmacyPickingSheetRow,
} from "@/services/pharmacy.service";
import {
  buildPickingSheetHtml,
  buildShelfLabelSheetHtml,
  escapeHtml,
} from "./pharmacy-storage-print";
import type { ShelfLabel } from "./pharmacy-storage.helpers";

const label = (fullCode: string, name = fullCode): ShelfLabel => ({
  fullCode,
  name,
  nodeType: "Shelf",
  isRefrigerated: false,
});

const row = (
  overrides: Partial<PharmacyPickingSheetRow> = {},
): PharmacyPickingSheetRow => ({
  id: "batch-1",
  medicineId: "med-1",
  medicineName: "Tacrolimus 0.1% Ointment",
  medicineCode: "M1",
  strength: "0.1%",
  category: null,
  batchNo: "TAC-4471",
  expiryDate: "2026-10-31",
  daysToExpiry: 72,
  bucket: "within90",
  status: "Active",
  stockQty: 6,
  stockValue: 1800,
  mrp: 420,
  purchasePrice: 300,
  supplierName: null,
  supplierInvoiceNo: null,
  receivedAt: null,
  storageFullCode: "DW1-R1-S1",
  storageName: "Rack 1, shelf 1",
  isRefrigerated: false,
  ...overrides,
});

const sheet = (
  rows: PharmacyPickingSheetRow[],
  unplaced = 0,
): PharmacyPickingSheet => ({
  withinDays: 90,
  generatedAt: "2026-08-20T11:00:00.000Z",
  rows,
  totals: {
    lineCount: rows.length,
    stockQty: rows.reduce((sum, entry) => sum + entry.stockQty, 0),
    stockValue: rows.reduce((sum, entry) => sum + entry.stockValue, 0),
    unplaced,
  },
});

describe("escapeHtml", () => {
  it("escapes every character that could break out of the markup", () => {
    assert.equal(
      escapeHtml(`<b>"R&D" 'x'</b>`),
      "&lt;b&gt;&quot;R&amp;D&quot; &#39;x&#39;&lt;/b&gt;",
    );
  });

  it("escapes the ampersand first, so entities are not double-escaped", () => {
    // Escaping `<` before `&` would turn `&lt;` into `&amp;lt;`.
    assert.equal(escapeHtml("<"), "&lt;");
  });
});

describe("buildShelfLabelSheetHtml", () => {
  it("prints the code as both a barcode and readable text", () => {
    // A label only a scanner can read is useless the moment the scanner is on
    // the other counter.
    const html = buildShelfLabelSheetHtml([label("DW1-R1-S1")], "a4-24");
    assert.ok(html.includes(">DW1-R1-S1<"));
    assert.ok(html.includes("<svg class=\"bars\""));
    assert.ok(html.includes("<path d=\"M"));
  });

  it("pads a part-used sheet so the grid stays square", () => {
    const html = buildShelfLabelSheetHtml([label("A"), label("B")], "a4-8");
    assert.equal((html.match(/class="label blank"/g) ?? []).length, 6);
  });

  it("lays the grid out in the preset's columns", () => {
    const wide = buildShelfLabelSheetHtml([label("A")], "a4-24");
    const narrow = buildShelfLabelSheetHtml([label("A")], "a4-12");
    assert.ok(wide.includes("repeat(3, 1fr)"));
    assert.ok(narrow.includes("repeat(2, 1fr)"));
  });

  it("marks a cold-chain shelf on the label itself", () => {
    const html = buildShelfLabelSheetHtml(
      [{ ...label("DW1-F1"), isRefrigerated: true }],
      "a4-12",
    );
    assert.ok(html.includes("COLD"));
  });

  it("escapes a shelf name rather than letting it swallow the label", () => {
    const html = buildShelfLabelSheetHtml(
      [label("DW1-R1", "Creams <2 kg>")],
      "a4-12",
    );
    assert.ok(html.includes("Creams &lt;2 kg&gt;"));
    assert.ok(!html.includes("<2 kg>"));
  });

  it("produces an empty sheet for no labels rather than a blank page", () => {
    const html = buildShelfLabelSheetHtml([], "a4-24");
    assert.ok(!html.includes('class="label'));
  });
});

describe("buildPickingSheetHtml", () => {
  it("groups by shelf and keeps the walking order", () => {
    const html = buildPickingSheetHtml(
      sheet([
        row({ storageFullCode: "DW1-R1-S9", storageName: "Shelf 9" }),
        row({ storageFullCode: "DW1-R1-S10", storageName: "Shelf 10" }),
      ]),
      { branchName: "Dwarka" },
    );
    assert.ok(html.indexOf("DW1-R1-S9") < html.indexOf("DW1-R1-S10"));
  });

  it("leaves a tick box and a count box on every line", () => {
    // The sheet's job is to come back marked up.
    const html = buildPickingSheetHtml(sheet([row(), row()]), {});
    assert.equal((html.match(/<td class="tick"><\/td>/g) ?? []).length, 2);
    assert.equal((html.match(/<td class="count"><\/td>/g) ?? []).length, 2);
  });

  it("never breaks a page through the middle of a shelf", () => {
    const html = buildPickingSheetHtml(sheet([row()]), {});
    assert.ok(html.includes("break-inside: avoid"));
  });

  it("says why the unplaced lines are at the end", () => {
    const html = buildPickingSheetHtml(
      sheet([row({ storageFullCode: null, storageName: null })], 1),
      {},
    );
    assert.ok(html.includes("Not placed on any shelf"));
    assert.ok(html.includes("1 line sit"));
  });

  it("says so plainly when nothing is expiring", () => {
    const html = buildPickingSheetHtml(sheet([]), {});
    assert.ok(html.includes("Nothing expires in this window"));
  });

  it("escapes a medicine name", () => {
    const html = buildPickingSheetHtml(
      sheet([row({ medicineName: "Betnovate <N>" })]),
      {},
    );
    assert.ok(html.includes("Betnovate &lt;N&gt;"));
  });
});
