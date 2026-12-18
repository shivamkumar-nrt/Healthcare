import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  PharmacyPickingSheetRow,
  PharmacyStorageLocation,
  PharmacyStorageNodeType,
} from "@/services/pharmacy.service";
import {
  allowedChildTypes,
  flattenStorageTree,
  groupPickingSheet,
  labelSheetPreset,
  LABEL_SHEET_PRESETS,
  padLabelsToSheet,
  previewFullCode,
} from "./pharmacy-storage.helpers";

const node = (
  id: string,
  parentId: string | null,
  nodeType: PharmacyStorageNodeType,
  fullCode: string,
): PharmacyStorageLocation => ({
  id,
  branchId: "branch-1",
  parentId,
  nodeType,
  code: fullCode.split("-").at(-1) ?? fullCode,
  fullCode,
  name: fullCode,
  isRefrigerated: false,
  minCelsius: null,
  maxCelsius: null,
  isActive: true,
  notes: null,
});

const pickRow = (
  overrides: Partial<PharmacyPickingSheetRow>,
): PharmacyPickingSheetRow => ({
  id: "batch-1",
  medicineId: "med-1",
  medicineName: "Item",
  medicineCode: "M1",
  strength: null,
  category: null,
  batchNo: "B1",
  expiryDate: "2026-12-31",
  daysToExpiry: 40,
  bucket: "within90",
  status: "Active",
  stockQty: 5,
  stockValue: 100,
  mrp: 30,
  purchasePrice: 20,
  supplierName: null,
  supplierInvoiceNo: null,
  receivedAt: null,
  storageFullCode: "DW1-R1-S1",
  storageName: "Shelf 1",
  isRefrigerated: false,
  ...overrides,
});

describe("flattenStorageTree", () => {
  const tree = [
    node("room", null, "Room", "DW1"),
    node("rack", "room", "Rack", "DW1-R1"),
    node("shelf", "rack", "Shelf", "DW1-R1-S1"),
    node("room2", null, "Room", "DW2"),
  ];

  it("indents each level and keeps children under their parent", () => {
    const rows = flattenStorageTree(tree);
    assert.deepEqual(
      rows.map((row) => [row.node.id, row.depth]),
      [
        ["room", 0],
        ["rack", 1],
        ["shelf", 2],
        ["room2", 0],
      ],
    );
  });

  it("marks which rows can be expanded", () => {
    const rows = flattenStorageTree(tree);
    assert.deepEqual(
      rows.map((row) => row.hasChildren),
      [true, true, false, false],
    );
  });

  it("keeps a node whose parent was filtered out", () => {
    // Hiding retired shelves must not take their live children off the screen
    // as well - the child still exists and still holds stock.
    const orphaned = [node("shelf", "retired-rack", "Shelf", "DW1-R9-S1")];
    const rows = flattenStorageTree(orphaned);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].depth, 0);
  });

  it("does not loop forever on data that points at itself", () => {
    const cyclic = [node("a", "b", "Rack", "A"), node("b", "a", "Rack", "B")];
    const rows = flattenStorageTree(cyclic);
    // Both rows appear once each; the walk stops rather than recursing.
    assert.equal(rows.length, 2);
  });

  it("returns nothing for an empty tree rather than throwing", () => {
    assert.deepEqual(flattenStorageTree([]), []);
  });
});

describe("allowedChildTypes", () => {
  it("offers only a room at the top", () => {
    assert.deepEqual(allowedChildTypes(null), ["Room"]);
  });

  it("allows skipping a level, because not every clinic has racks", () => {
    const room = node("room", null, "Room", "DW1");
    assert.deepEqual(allowedChildTypes(room), ["Rack", "Shelf", "Bin"]);
  });

  it("offers nothing inside a bin", () => {
    const bin = node("bin", "shelf", "Bin", "DW1-R1-S1-B1");
    assert.deepEqual(allowedChildTypes(bin), []);
  });
});

describe("previewFullCode", () => {
  it("composes the path from the parent", () => {
    const rack = node("rack", "room", "Rack", "DW1-R1");
    assert.equal(previewFullCode(rack, "s2"), "DW1-R1-S2");
  });

  it("uppercases, so the preview matches what gets stored", () => {
    assert.equal(previewFullCode(null, "dw1"), "DW1");
  });

  it("shows the parent alone while the code is still empty", () => {
    const rack = node("rack", "room", "Rack", "DW1-R1");
    assert.equal(previewFullCode(rack, "  "), "DW1-R1");
    assert.equal(previewFullCode(null, ""), "");
  });
});

describe("groupPickingSheet", () => {
  it("keeps the walking order the server sorted into", () => {
    // Deliberately not alphabetical: S10 comes after S9 on foot.
    const rows = [
      pickRow({ storageFullCode: "DW1-R1-S9" }),
      pickRow({ storageFullCode: "DW1-R1-S10" }),
      pickRow({ storageFullCode: "DW1-R1-S9" }),
    ];
    assert.deepEqual(
      groupPickingSheet(rows).map((group) => group.storageFullCode),
      ["DW1-R1-S9", "DW1-R1-S10"],
    );
  });

  it("collects rows and totals per shelf", () => {
    const rows = [
      pickRow({ storageFullCode: "DW1-R1-S1", stockValue: 10.005 }),
      pickRow({ storageFullCode: "DW1-R1-S1", stockValue: 20.001 }),
    ];
    const [group] = groupPickingSheet(rows);
    assert.equal(group.rows.length, 2);
    assert.equal(group.stockValue, 30.01);
  });

  it("keeps unplaced rows as their own group rather than dropping them", () => {
    const rows = [
      pickRow({ storageFullCode: "DW1-R1-S1" }),
      pickRow({ storageFullCode: null, storageName: null }),
    ];
    const groups = groupPickingSheet(rows);
    assert.equal(groups.length, 2);
    assert.equal(groups[1].storageFullCode, null);
  });

  it("returns nothing for no rows", () => {
    assert.deepEqual(groupPickingSheet([]), []);
  });
});

describe("padLabelsToSheet", () => {
  const label = (fullCode: string) => ({
    fullCode,
    name: fullCode,
    nodeType: "Shelf" as const,
    isRefrigerated: false,
  });

  it("fills the rest of a part-used sheet with blanks", () => {
    const padded = padLabelsToSheet([label("A"), label("B")], 4);
    assert.equal(padded.length, 4);
    assert.deepEqual(padded.slice(2), [null, null]);
  });

  it("adds nothing when the labels already fill the sheet", () => {
    const padded = padLabelsToSheet([label("A"), label("B")], 2);
    assert.equal(padded.length, 2);
  });

  it("pads across more than one sheet", () => {
    const labels = Array.from({ length: 5 }, (_, i) => label(`L${i}`));
    assert.equal(padLabelsToSheet(labels, 4).length, 8);
  });

  it("returns nothing for no labels, rather than a blank sheet", () => {
    assert.deepEqual(padLabelsToSheet([], 24), []);
  });
});

describe("labelSheetPreset", () => {
  it("finds a preset by id", () => {
    assert.equal(labelSheetPreset("a4-12").perSheet, 12);
  });

  it("divides evenly into columns, or the last row would be ragged", () => {
    for (const preset of LABEL_SHEET_PRESETS) {
      assert.equal(
        preset.perSheet % preset.columns,
        0,
        `${preset.id} does not fill whole rows`,
      );
    }
  });
});
