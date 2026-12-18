import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  canPrefillPlanItems,
  packagePlanItems,
  packageValidityOption,
  type PackagePlanProcedure,
} from "./procedure-record-package-plan.ts";

const PEEL: PackagePlanProcedure = {
  procedureId: "proc-peel",
  procedureName: "Chemical Peel — Glycolic 20%",
  baseCost: 2500,
  gstPercent: 18,
  count: 6,
};

describe("packageValidityOption", () => {
  test("maps the stored day counts the dropdown can express", () => {
    assert.equal(packageValidityOption(90), "3 months");
    assert.equal(packageValidityOption(180), "6 months");
    assert.equal(packageValidityOption(365), "12 months");
  });

  test("refuses to round a validity the dropdown cannot express", () => {
    // 45 days is not "3 months". Validity is what the patient is held to, so a
    // near miss is left alone rather than quietly widened.
    assert.equal(packageValidityOption(45), null);
    assert.equal(packageValidityOption(200), null);
    assert.equal(packageValidityOption(null), null);
    assert.equal(packageValidityOption(undefined), null);
    assert.equal(packageValidityOption(Number.NaN), null);
  });
});

describe("packagePlanItems", () => {
  test("builds a plan line per package procedure", () => {
    const [line] = packagePlanItems([PEEL], new Map());

    assert.equal(line.procedureId, "proc-peel");
    assert.equal(line.name, "Chemical Peel — Glycolic 20%");
    assert.equal(line.sessions, "6");
    assert.equal(line.rate, "2500");
    assert.equal(line.catalogRate, 2500);
    assert.equal(line.gstPercent, 18);
    assert.equal(line.taxTreatment, "taxable");
  });

  test("treats a zero-GST procedure as exempt", () => {
    const [line] = packagePlanItems(
      [{ ...PEEL, gstPercent: 0 }],
      new Map(),
    );
    assert.equal(line.taxTreatment, "exempt");
    assert.equal(line.gstPercent, 0);
  });

  test("carries the injectable flag the caller resolved from the catalogue", () => {
    const [line] = packagePlanItems(
      [PEEL],
      new Map([["proc-peel", true]]),
    );
    assert.equal(line.isInjectable, true);
  });

  test("never claims injectable when the catalogue did not say so", () => {
    // The package payload has no such field; an unresolved procedure must not
    // read as safe by omission — the caller is expected to prefill nothing
    // rather than pass a half-filled map, and this pins the default.
    const [line] = packagePlanItems([PEEL], new Map());
    assert.equal(line.isInjectable, false);
  });

  test("floors a nonsense sitting count to one", () => {
    assert.equal(packagePlanItems([{ ...PEEL, count: 0 }], new Map())[0].sessions, "1");
    assert.equal(packagePlanItems([{ ...PEEL, count: -3 }], new Map())[0].sessions, "1");
  });
});

describe("canPrefillPlanItems", () => {
  test("an untouched plan may be filled from the package", () => {
    assert.equal(canPrefillPlanItems([]), true);
    assert.equal(canPrefillPlanItems([{ name: "" }]), true);
    assert.equal(canPrefillPlanItems([{ name: "   " }]), true);
  });

  test("lines somebody typed are never written over", () => {
    assert.equal(canPrefillPlanItems([{ name: "Tear trough filler" }]), false);
    assert.equal(
      canPrefillPlanItems([{ name: "" }, { name: "Tear trough filler" }]),
      false,
    );
  });
});
