import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getAppointmentCategoryMeta,
  getConsultationLineColors,
  isScheduleCategoryType,
  parseServiceCatalogueSelection,
  resolveServiceLineKind,
  SCHEDULE_CATEGORY_LEGEND,
  SCHEDULE_CATEGORY_TYPES,
  SESSION_TYPE_COLORS,
} from "./schedule-category.helpers.ts";

describe("schedule category helpers", () => {
  test("resolves color, label, and icon for every known booking category", () => {
    for (const type of SCHEDULE_CATEGORY_TYPES) {
      const meta = getAppointmentCategoryMeta(type);
      assert.equal(meta.isKnown, true);
      assert.equal(meta.key, type);
      assert.equal(meta.label, type);
      assert.equal(meta.colors, SESSION_TYPE_COLORS[type]);
      assert.ok(meta.colors.badge.length > 0);
      assert.ok(meta.Icon, "expected an icon component");
    }
  });

  test("abbreviates only the long Teleconsultation label", () => {
    assert.equal(getAppointmentCategoryMeta("Teleconsultation").shortLabel, "Tele");
    assert.equal(getAppointmentCategoryMeta("OPD").shortLabel, "OPD");
    assert.equal(getAppointmentCategoryMeta("Surgery").shortLabel, "Surgery");
    assert.equal(getAppointmentCategoryMeta("Procedure").shortLabel, "Procedure");
  });

  test("trims surrounding whitespace before matching a category", () => {
    const meta = getAppointmentCategoryMeta("  Surgery  ");
    assert.equal(meta.isKnown, true);
    assert.equal(meta.key, "Surgery");
    assert.equal(meta.colors, SESSION_TYPE_COLORS.Surgery);
  });

  test("falls back to a neutral treatment for unknown, empty, or missing categories", () => {
    for (const value of ["", "   ", "Walk-in", null, undefined]) {
      const meta = getAppointmentCategoryMeta(value);
      assert.equal(meta.isKnown, false);
      assert.equal(meta.colors.badge.includes("gray"), true);
      assert.ok(meta.Icon, "fallback still exposes an icon");
    }

    assert.equal(getAppointmentCategoryMeta("Walk-in").label, "Walk-in");
    assert.equal(getAppointmentCategoryMeta(null).label, "Unknown");
  });

  test("isScheduleCategoryType is a correct type guard", () => {
    assert.equal(isScheduleCategoryType("OPD"), true);
    assert.equal(isScheduleCategoryType("opd"), false);
    assert.equal(isScheduleCategoryType("Consultation"), false);
  });

  test("legend covers all categories in enum order", () => {
    assert.deepEqual(
      SCHEDULE_CATEGORY_LEGEND.map((entry: { type: string }) => entry.type),
      [...SCHEDULE_CATEGORY_TYPES],
    );
    for (const entry of SCHEDULE_CATEGORY_LEGEND) {
      assert.equal(entry.colors, SESSION_TYPE_COLORS[entry.type]);
      assert.ok(entry.Icon, "legend entry exposes an icon");
    }
  });

  test("a catalogue line is a procedure, anything else is not", () => {
    assert.equal(resolveServiceLineKind("procedure"), "Procedure");
    assert.equal(resolveServiceLineKind(" procedure "), "Procedure");
    assert.equal(resolveServiceLineKind("custom"), "Other");
    assert.equal(resolveServiceLineKind(null), "Other");
    assert.equal(resolveServiceLineKind(undefined), "Other");
    // Keyed off `source`, never the line's text — a custom line a human named
    // "Procedure follow-up" is still a custom line.
    assert.equal(resolveServiceLineKind("Procedure"), "Other");
  });

  test("the picker's value says whether a procedure or a package was chosen", () => {
    assert.deepEqual(parseServiceCatalogueSelection("procedure:abc-123"), {
      kind: "procedure",
      id: "abc-123",
    });
    assert.deepEqual(parseServiceCatalogueSelection("package:pkg-9"), {
      kind: "package",
      id: "pkg-9",
    });
    // An id containing a colon keeps all of it, rather than being truncated at
    // the first separator the way a naive split would.
    assert.deepEqual(parseServiceCatalogueSelection("package:a:b"), {
      kind: "package",
      id: "a:b",
    });
  });

  test("an unprefixed or malformed selection adds nothing", () => {
    // The failure mode this guards is the bad one: a bare id silently treated as
    // a procedure would bill a package at a procedure's price.
    assert.equal(parseServiceCatalogueSelection("abc-123"), null);
    assert.equal(parseServiceCatalogueSelection("procedure:"), null);
    assert.equal(parseServiceCatalogueSelection(":abc"), null);
    assert.equal(parseServiceCatalogueSelection("bundle:abc"), null);
    assert.equal(parseServiceCatalogueSelection(""), null);
    assert.equal(parseServiceCatalogueSelection(null), null);
  });

  test("the consultation line uses the shared OPD colour, not a new one", () => {
    // A consultation fee must read as the same OPD colour here as on the
    // calendar card, so a new palette cannot be introduced by accident. Service
    // lines no longer share this palette: each is shown in its own service's
    // calendar colour, which `resolveServiceLineColor` decides.
    assert.equal(getConsultationLineColors(), SESSION_TYPE_COLORS.OPD);
  });
});
