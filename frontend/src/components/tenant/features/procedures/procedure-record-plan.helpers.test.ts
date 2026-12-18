import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  advisedIntervalPayload,
  advisedItemIntervalDays,
  advisedPlanTotals,
  formatAdvisedIntervalDays,
  parseAdvisedInterval,
} from "@/components/tenant/features/patients/journey/journey.helpers";
import {
  costPlanDraft,
  derivePlanName,
  normalisePlanInterval,
  effectivePackagePricing,
  packagePricingFromPackage,
  planCostBlocker,
  planDisplayName,
  planIntervalError,
  type PlanCostingInput,
} from "./procedure-record-plan.helpers";

/*
 * "GST Peel Package": Chemical Peel ₹1,500 included, package ₹8,000, GST 18%
 * — the patient pays ₹9,440, not the peel's ₹1,500. It was saved with a ₹200
 * room charge, which is no longer charged (04-11-2026).
 */
const PEEL_PACKAGE = packagePricingFromPackage({
  id: "pkg-peel",
  code: "PKG-007",
  name: "GST Peel Package",
  packagePrice: 8000,
  roomCharges: 200,
  gstPercent: 18,
  individualTotal: 1500,
});

const PEEL_LINE = {
  name: "Chemical Peel",
  sessions: "1",
  rate: "1500",
  gstPercent: 0,
  taxTreatment: "exempt" as const,
};

function draft(overrides: Partial<PlanCostingInput> = {}): PlanCostingInput {
  return {
    planType: "PACKAGE",
    packagePricing: PEEL_PACKAGE,
    discountPercent: "0",
    items: [PEEL_LINE],
    ...overrides,
  };
}

describe("package pricing in a plan", () => {
  test("a picked package carries its own price breakdown", () => {
    assert.deepEqual(PEEL_PACKAGE, {
      packageId: "pkg-peel",
      packageCode: "PKG-007",
      packageName: "GST Peel Package",
      packagePrice: 8000,
      roomCharges: 0,
      packageSubtotal: 8000,
      gstPercent: 18,
      gstAmount: 1440,
      finalPrice: 9440,
      individualTotal: 1500,
      savings: 0,
    });
  });

  test("a package plan costs the package's final price, not its line rates", () => {
    const totals = costPlanDraft(draft());
    assert.equal(totals.subtotal, 8000);
    assert.equal(totals.taxAmount, 1440);
    assert.equal(totals.payable, 9440);
  });

  test("editing an included line's sessions does not change the price", () => {
    const totals = costPlanDraft(
      draft({ items: [{ ...PEEL_LINE, sessions: "6" }] }),
    );
    assert.equal(totals.payable, 9440);
  });

  test("the plan discount comes off before GST", () => {
    const totals = costPlanDraft(draft({ discountPercent: "10" }));
    // 8000 − 10% = 7200, + 18% GST (648 × 2) = 8496
    assert.equal(totals.net, 7200);
    assert.equal(totals.discountAmount, 800);
    assert.equal(totals.taxAmount, 1296);
    assert.equal(totals.payable, 8496);
  });

  test("a typed package name with no saved package costs its lines", () => {
    const totals = costPlanDraft(draft({ packagePricing: null }));
    assert.equal(totals.payable, 1500);
  });

  test("the same draft switched to Single Procedure costs its lines", () => {
    const totals = costPlanDraft(draft({ planType: "SINGLE" }));
    assert.equal(totals.payable, 1500);
  });

  test("shows the saving when the package is cheaper than its services", () => {
    const bundle = packagePricingFromPackage({
      id: "pkg-glow",
      name: "Glow",
      packagePrice: 10000,
      roomCharges: 0,
      gstPercent: 0,
      individualTotal: 15000,
    });
    assert.equal(bundle.finalPrice, 10000);
    assert.equal(bundle.savings, 5000);
  });

  test("a saved package plan reads back at its package price", () => {
    const totals = advisedPlanTotals({
      items: [{ sessions: 1, rate: 1500 }],
      discountPercent: "0.00",
      packagePricing: PEEL_PACKAGE,
    });
    assert.equal(totals.payable, 9440);
    assert.equal(
      advisedPlanTotals({
        items: [{ sessions: 1, rate: 1500 }],
        discountPercent: "0.00",
        packagePricing: null,
      }).payable,
      1500,
    );
  });
});

describe("interval — typed or picked", () => {
  test("reads the presets", () => {
    assert.deepEqual(parseAdvisedInterval("4 weeks"), {
      ok: true,
      days: 28,
      label: "4 weeks",
    });
    assert.deepEqual(parseAdvisedInterval("—"), {
      ok: true,
      days: null,
      label: "—",
    });
    assert.deepEqual(parseAdvisedInterval(""), {
      ok: true,
      days: null,
      label: "—",
    });
  });

  test("reads typed days, weeks and months in any common spelling", () => {
    assert.deepEqual(parseAdvisedInterval("10 days"), {
      ok: true,
      days: 10,
      label: "10 days",
    });
    assert.equal(normalisePlanInterval("3w"), "3 weeks");
    assert.equal(normalisePlanInterval(" 2  Months "), "2 months");
    assert.equal(normalisePlanInterval("1 wk"), "1 week");
    assert.equal(normalisePlanInterval("1 month"), "1 month");
    // A bare number is days.
    assert.equal(normalisePlanInterval("10"), "10 days");
  });

  test("refuses what is not an interval, and leaves it as typed", () => {
    assert.match(planIntervalError("ten days") ?? "", /days, weeks or months/);
    assert.match(planIntervalError("10 fortnights") ?? "", /days, weeks or months/);
    assert.match(planIntervalError("0 days") ?? "", /between 1 day and 24 months/);
    assert.match(planIntervalError("800 days") ?? "", /between 1 day and 24 months/);
    assert.equal(normalisePlanInterval("ten days"), "ten days");
    assert.equal(planIntervalError("24 months"), null);
  });

  test("is saved as days, with weeks too only when it is whole weeks", () => {
    assert.deepEqual(advisedIntervalPayload("10 days"), {
      intervalDays: 10,
      intervalWeeks: null,
    });
    assert.deepEqual(advisedIntervalPayload("6 weeks"), {
      intervalDays: 42,
      intervalWeeks: 6,
    });
    assert.deepEqual(advisedIntervalPayload("—"), {
      intervalDays: null,
      intervalWeeks: null,
    });
  });

  test("reads back saved plans, including those with weeks only", () => {
    assert.equal(advisedItemIntervalDays({ intervalWeeks: 4 }), 28);
    assert.equal(
      advisedItemIntervalDays({ intervalWeeks: null, intervalDays: 10 }),
      10,
    );
    assert.equal(formatAdvisedIntervalDays(10), "10 days");
    assert.equal(formatAdvisedIntervalDays(28), "4 weeks");
    assert.equal(formatAdvisedIntervalDays(60), "2 months");
    assert.equal(formatAdvisedIntervalDays(null), "—");
  });
});

describe("plan name", () => {
  test("a single procedure is named from its procedure", () => {
    assert.equal(derivePlanName([{ name: "Chemical Peel" }]), "Chemical Peel");
  });

  test("several procedures are joined, each named once", () => {
    assert.equal(
      derivePlanName([
        { name: "Chemical Peel" },
        { name: " MNRF " },
        { name: "chemical peel" },
        { name: "" },
      ]),
      "Chemical Peel + MNRF",
    );
  });

  test("is held to the length the API stores", () => {
    const long = derivePlanName(
      Array.from({ length: 30 }, (_, i) => ({ name: `Procedure number ${i}` })),
    );
    assert.ok(long.length <= 200);
    assert.ok(long.endsWith("…"));
  });

  test("single mode ignores any name left over from Package mode", () => {
    assert.equal(
      planDisplayName({
        planType: "SINGLE",
        name: "GST Peel Package",
        items: [{ name: "Chemical Peel" }],
      }),
      "Chemical Peel",
    );
    assert.equal(
      planDisplayName({
        planType: "PACKAGE",
        name: "GST Peel Package",
        items: [{ name: "Chemical Peel" }],
      }),
      "GST Peel Package",
    );
  });
});

describe("Cost this plan", () => {
  const line = (name: string, interval = "—") => ({ name, interval });

  test("enables once one procedure line is valid — no plan name needed", () => {
    assert.equal(
      planCostBlocker({
        items: [line("Chemical Peel")],
        needsGate: false,
        gateComplete: false,
      }),
      null,
    );
  });

  test("stays disabled with no procedure", () => {
    assert.equal(
      planCostBlocker({ items: [line("")], needsGate: false, gateComplete: false }),
      "Add at least one procedure",
    );
  });

  test("stays disabled on an interval that cannot be saved", () => {
    assert.equal(
      planCostBlocker({
        items: [line("Chemical Peel", "soon")],
        needsGate: false,
        gateComplete: false,
      }),
      "Fix the interval on Chemical Peel",
    );
  });

  test("still waits for the injectables gate", () => {
    assert.match(
      planCostBlocker({
        items: [line("Filler", "10 days")],
        needsGate: true,
        gateComplete: false,
      }) ?? "",
      /injectables safety checks/,
    );
  });
});

describe("plan step markup", () => {
  const PLAN_STEP = readFileSync(
    path.join(
      process.cwd(),
      "src/components/tenant/features/procedures/ProcedureRecordPlanStep.tsx",
    ),
    "utf8",
  );

  test("has no Plan name field — single plans are named from their lines", () => {
    assert.doesNotMatch(PLAN_STEP, /"Plan name"/);
    assert.doesNotMatch(PLAN_STEP, /Single MNRF session/);
  });

  test("the interval is a combobox, not a fixed select", () => {
    assert.match(PLAN_STEP, /<IntervalCombobox\b/);
    assert.doesNotMatch(
      PLAN_STEP,
      /<NativeSelect[^>]*\n\s*value=\{item\.interval\}/,
    );
  });

  test("included lines are not charged on a package-priced plan", () => {
    assert.match(PLAN_STEP, /Included/);
    assert.match(PLAN_STEP, /<PackagePriceBreakdown\b/);
  });
});

/*
 * 04-11-2026: a package carries no GST of its own, but the plan selling it to
 * the patient may charge one, picked from GST & Taxes on the estimate.
 */
describe("GST picked on a package plan", () => {
  const NO_GST_PACKAGE = packagePricingFromPackage({
    id: "pkg-peel",
    name: "Peel Package",
    packagePrice: 8000,
    roomCharges: 0,
    gstPercent: 0,
    individualTotal: 9000,
  });
  const GST_18 = { taxRateId: "tax-18", ratePercent: 18, isExempt: false };

  test("charges the picked GST on the package price", () => {
    assert.deepEqual(
      effectivePackagePricing({
        planType: "PACKAGE",
        packagePricing: NO_GST_PACKAGE,
        planTax: GST_18,
      }),
      {
        ...NO_GST_PACKAGE,
        taxRateId: "tax-18",
        gstPercent: 18,
        gstAmount: 1440,
        finalPrice: 9440,
        savings: 0,
      },
    );
  });

  test("takes the discount off before the GST", () => {
    const totals = costPlanDraft({
      planType: "PACKAGE",
      packagePricing: NO_GST_PACKAGE,
      planTax: GST_18,
      discountPercent: "15",
      items: [],
    });
    // 8000 - 15% = 6800, + 18% GST 1224 = 8024, as the server charges.
    assert.equal(totals.net, 6800);
    assert.equal(totals.taxAmount, 1224);
    assert.equal(totals.payable, 8024);
  });

  test("an exempt tax charges none", () => {
    assert.equal(
      effectivePackagePricing({
        planType: "PACKAGE",
        packagePricing: NO_GST_PACKAGE,
        planTax: { taxRateId: "ex", ratePercent: 0, isExempt: true },
      })?.gstAmount,
      0,
    );
  });

  test("no tax picked keeps the package's own GST", () => {
    assert.equal(
      effectivePackagePricing({
        planType: "PACKAGE",
        packagePricing: NO_GST_PACKAGE,
        planTax: null,
      }),
      NO_GST_PACKAGE,
    );
  });
});
