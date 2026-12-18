import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPEARANCE_STATUS_ENTRIES,
  APPEARANCE_VISIT_NATURE_ENTRIES,
  areAppearanceFormValuesEqual,
  buildDefaultAppearanceFormValues,
  normaliseColorInput,
  toAppearanceFormValues,
  toAppearanceSettings,
  toAppearanceUpdatePayload,
} from "./appearance-settings.helpers.ts";
import {
  APPEARANCE_CALENDAR_CATEGORIES,
  APPEARANCE_CALENDAR_STATUSES,
  APPEARANCE_CALENDAR_VISIT_NATURES,
  buildAppearanceCssVariables,
  isHexColor,
} from "@/lib/appearance";

const EMPTY_RECORD = {
  typography: {},
  calendarColors: {},
} as never;

/**
 * The rule this whole screen turns on: a colour nobody has chosen is `null`,
 * and stays `null` through load, edit, save and reload.
 *
 * Filling an unset key with the hex it currently renders would look harmless in
 * the picker and be wrong in two ways — it freezes today's palette into the
 * clinic's record so a later change to the application never reaches them, and
 * for OPD it silently cuts the calendar's link to the brand colour set in
 * General settings.
 */

describe("loading", () => {
  test("an empty record yields the application defaults", () => {
    assert.deepEqual(
      toAppearanceFormValues(EMPTY_RECORD),
      buildDefaultAppearanceFormValues(),
    );
  });

  test("every colour starts unset", () => {
    const values = toAppearanceFormValues(EMPTY_RECORD);

    for (const key of APPEARANCE_CALENDAR_CATEGORIES) {
      assert.equal(values.category[key], null);
    }
    for (const key of APPEARANCE_CALENDAR_STATUSES) {
      assert.equal(values.status[key], null);
    }
    for (const key of APPEARANCE_CALENDAR_VISIT_NATURES) {
      assert.equal(values.visitNature[key], null);
    }
  });

  test("clamps a stored size outside what the controls offer", () => {
    const values = toAppearanceFormValues({
      typography: { baseFontSize: 40, radius: 99 },
      calendarColors: {},
    } as never);

    assert.equal(values.baseFontSize, 20);
    assert.equal(values.radius, 20);
  });

  test("discards a stored value that is not a colour", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: { status: { Waiting: "var(--brand-primary)" } },
    } as never);

    assert.equal(values.status.Waiting, null);
  });

  test("lower-cases a stored hex so the form and the record compare equal", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: { status: { Waiting: "#B0673F" } },
    } as never);

    assert.equal(values.status.Waiting, "#b0673f");
  });

  test("drops the card colouring axis an older record still holds", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: { cardColorBy: "doctor" },
    } as never);

    assert.equal(values.cardColorBy, "service");
  });

  test("drops a booking category colour an older record still holds", () => {
    const values = toAppearanceFormValues({
      typography: {},
      calendarColors: { category: { Surgery: "#b0673f" } },
    } as never);

    assert.equal(values.category.Surgery, null);
    assert.equal(
      toAppearanceUpdatePayload(values).calendarColors?.category?.Surgery,
      null,
      "the next save clears it from the record",
    );
  });
});

describe("saving", () => {
  test("sends every key, so a cleared override is distinguishable from an untouched one", () => {
    const values = buildDefaultAppearanceFormValues();
    values.status.Waiting = "#c9a24b";

    const payload = toAppearanceUpdatePayload(values);

    assert.equal(payload.calendarColors?.status?.Waiting, "#c9a24b");
    assert.equal(payload.calendarColors?.status?.Engaged, null);
    assert.equal(
      Object.keys(payload.calendarColors?.status ?? {}).length,
      APPEARANCE_CALENDAR_STATUSES.length,
    );
  });

  test("survives a save and reload unchanged", () => {
    const values = buildDefaultAppearanceFormValues();
    values.fontFamily = "ibm-plex-sans";
    values.baseFontSize = 17;
    values.density = "compact";
    values.visitNature.Procedure = "#b0673f";

    const payload = toAppearanceUpdatePayload(values);
    const reloaded = toAppearanceFormValues({
      typography: payload.typography,
      calendarColors: payload.calendarColors,
    } as never);

    assert.ok(areAppearanceFormValuesEqual(values, reloaded));
  });

  test("an untouched form saves as a record that emits no CSS at all", () => {
    const payload = toAppearanceUpdatePayload(
      buildDefaultAppearanceFormValues(),
    );
    const reloaded = toAppearanceFormValues({
      typography: payload.typography,
      calendarColors: payload.calendarColors,
    } as never);

    assert.deepEqual(
      buildAppearanceCssVariables(toAppearanceSettings(reloaded)),
      {},
    );
  });
});

describe("typing a hex", () => {
  test("holds a half-typed value back rather than storing it", () => {
    assert.equal(normaliseColorInput("#4f4a"), null);
    assert.equal(normaliseColorInput("#"), null);
    assert.equal(normaliseColorInput(""), null);
    assert.equal(normaliseColorInput("   "), null);
  });

  test("accepts both hex lengths and normalises the case", () => {
    assert.equal(normaliseColorInput("#4F4"), "#4f4");
    assert.equal(normaliseColorInput(" #4F46E5 "), "#4f46e5");
  });

  test("refuses anything that is not a hex", () => {
    for (const value of [
      "red",
      "rgb(1,2,3)",
      "var(--brand-primary)",
      "#fff;}:root{--brand-primary:red",
    ]) {
      assert.equal(normaliseColorInput(value), null);
    }
  });
});

describe("the rows the page renders", () => {
  test("offers a row for every key the API knows", () => {
    assert.deepEqual(
      APPEARANCE_STATUS_ENTRIES.map((entry) => entry.key),
      [...APPEARANCE_CALENDAR_STATUSES],
    );
    assert.deepEqual(
      APPEARANCE_VISIT_NATURE_ENTRIES.map((entry) => entry.key),
      [...APPEARANCE_CALENDAR_VISIT_NATURES],
    );
  });

  // The seed is what the picker opens on the first time somebody overrides a
  // key; it is never written on its own. A missing one would open the picker on
  // black, which reads as "the current colour is black".
  test("every row can seed its picker", () => {
    for (const entry of [
      ...APPEARANCE_STATUS_ENTRIES,
      ...APPEARANCE_VISIT_NATURE_ENTRIES,
    ]) {
      assert.ok(
        isHexColor(entry.seed),
        `${entry.key} has no valid seed colour (${entry.seed})`,
      );
      assert.ok(
        entry.cssVar.startsWith("--cal-"),
        `${entry.key} points at ${entry.cssVar}, which is not a calendar variable`,
      );
    }
  });
});

// The default base size is 17.3px, and the API took whole pixels only, so a
// clinic on the default could not save Appearance at all. The size is sent as
// it is; the API now takes it.
test("sends the default fractional base size unchanged", () => {
  const values = buildDefaultAppearanceFormValues();
  assert.equal(toAppearanceUpdatePayload(values).typography?.baseFontSize, 17.3);
});
