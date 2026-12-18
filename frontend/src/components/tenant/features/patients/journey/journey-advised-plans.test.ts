import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

import {
  advisedDiscountError,
  autoDiscountFor,
  advisedPlanNeedsApproval,
  calculateAdvisedPlanTotals,
  DIRECTOR_SPECIAL_DISCOUNT_REASON,
  discountCapFor,
  formatRupees,
} from "./journey.helpers";

describe("advised plan totals", () => {
  test("multiplies each line by its sessions", () => {
    const totals = calculateAdvisedPlanTotals(
      [{ sessions: 3, rate: 9500, taxTreatment: "exempt" }],
      0,
    );

    assert.equal(totals.subtotal, 28500);
    assert.equal(totals.payable, 28500);
  });

  test("applies the discount before GST, not after", () => {
    // 10000 − 10% = 9000 taxable, +18% = 10620. Taxing first would bill 10620
    // and then discount to 9558 — a different, wrong figure.
    const totals = calculateAdvisedPlanTotals(
      [{ sessions: 2, rate: 5000, gstPercent: 18, taxTreatment: "taxable" }],
      10,
    );

    assert.equal(totals.net, 9000);
    assert.equal(totals.discountAmount, 1000);
    assert.equal(totals.taxAmount, 1620);
    assert.equal(totals.payable, 10620);
  });

  test("taxes each line on its own treatment rather than blending one rate", () => {
    const totals = calculateAdvisedPlanTotals(
      [
        { sessions: 1, rate: 4000, gstPercent: 18, taxTreatment: "exempt" },
        { sessions: 1, rate: 1000, gstPercent: 18, taxTreatment: "taxable" },
      ],
      0,
    );

    assert.equal(totals.net, 5000);
    assert.equal(totals.taxAmount, 180);
    assert.equal(totals.payable, 5180);
  });

  test("an empty plan totals zero rather than NaN", () => {
    assert.deepEqual(calculateAdvisedPlanTotals([], 0), {
      subtotal: 0,
      discountAmount: 0,
      net: 0,
      taxAmount: 0,
      payable: 0,
    });
  });

  test("a half-typed row does not poison the total", () => {
    const totals = calculateAdvisedPlanTotals(
      [
        { sessions: Number.NaN, rate: 5000, taxTreatment: "exempt" },
        { sessions: 1, rate: 1000, taxTreatment: "exempt" },
      ],
      0,
    );

    assert.equal(totals.payable, 1000);
  });

  test("agrees with the backend on the same inputs", () => {
    // The figure the patient is shown here is the figure they are billed, so
    // this mirrors `calculateTotals` in patient-journey-advised-plans.service.
    const totals = calculateAdvisedPlanTotals(
      [
        { sessions: 3, rate: 9500, gstPercent: 18, taxTreatment: "taxable" },
        { sessions: 3, rate: 8500, gstPercent: 18, taxTreatment: "taxable" },
      ],
      10,
    );

    assert.equal(totals.subtotal, 54000);
    assert.equal(totals.net, 48600);
    assert.equal(totals.taxAmount, 8748);
    assert.equal(totals.payable, 57348);
  });
});

describe("advised plan approval warning", () => {
  test("says nothing about an ordinary plan", () => {
    assert.equal(
      advisedPlanNeedsApproval([{ rate: 5000, catalogRate: 5000 }], 0),
      null,
    );
  });

  test("lets a discount up to the threshold through", () => {
    assert.equal(
      advisedPlanNeedsApproval([{ rate: 5000, catalogRate: 5000 }], 10),
      null,
    );
  });

  test("warns before saving a discount past the threshold", () => {
    const warning = advisedPlanNeedsApproval(
      [{ rate: 5000, catalogRate: 5000 }],
      15,
    );
    assert.match(String(warning), /Director approval/);
  });

  test("warns on a line priced meaningfully under the catalogue", () => {
    const warning = advisedPlanNeedsApproval(
      [{ rate: 4000, catalogRate: 5000 }],
      0,
    );
    assert.match(String(warning), /under the catalogue/);
  });

  test("ignores a rate a shade under, and one above", () => {
    assert.equal(
      advisedPlanNeedsApproval([{ rate: 4600, catalogRate: 5000 }], 0),
      null,
    );
    assert.equal(
      advisedPlanNeedsApproval([{ rate: 7000, catalogRate: 5000 }], 0),
      null,
    );
  });

  test("has nothing to compare a free-text line against", () => {
    assert.equal(
      advisedPlanNeedsApproval([{ rate: 50, catalogRate: null }], 0),
      null,
    );
  });
});

/*
 * 04-11-2026: the discount a plan may carry depends on how the patient pays.
 * Mirrors the backend's advised-plan-discount.
 */
describe("discount by payment plan", () => {
  test("caps the discount by payment plan, 10% when none is chosen", () => {
    assert.equal(discountCapFor("Full payment now"), 25);
    assert.equal(discountCapFor("50% now, balance before session 2"), 15);
    assert.equal(discountCapFor("Per session"), 10);
    assert.equal(discountCapFor(""), 10);
  });

  test("allows no discount, and anything up to the cap", () => {
    assert.equal(advisedDiscountError(0, "Per session", ""), null);
    assert.equal(
      advisedDiscountError(25, "Full payment now", "Package conversion offer"),
      null,
    );
  });

  test("refuses more than the cap for an ordinary reason", () => {
    assert.equal(
      advisedDiscountError(
        16,
        "50% now, balance before session 2",
        "Package conversion offer",
      ),
      'Up to 15% for "50% now, balance before session 2". For more, choose "Director-approved special".',
    );
  });

  test("lets a Director-approved special past the cap, with a warning", () => {
    assert.equal(
      advisedDiscountError(40, "Per session", DIRECTOR_SPECIAL_DISCOUNT_REASON),
      null,
    );
    assert.match(
      String(
        advisedPlanNeedsApproval([], 40, {
          paymentPlan: "Per session",
          discountReason: DIRECTOR_SPECIAL_DISCOUNT_REASON,
        }),
      ),
      /Director approval/,
    );
  });

  test("a discount within the payment plan's cap needs no approval", () => {
    assert.equal(
      advisedPlanNeedsApproval([], 25, { paymentPlan: "Full payment now" }),
      null,
    );
  });
});

/*
 * QA (04-11-2026): with the payment plan and reason both picked the discount
 * stayed at 0. Picking them now applies the payment plan's discount.
 */
describe("discount applied by payment plan", () => {
  test("applies the payment plan's discount for an ordinary reason", () => {
    assert.equal(
      autoDiscountFor("Full payment now", "Package conversion offer", "0"),
      "25",
    );
    assert.equal(
      autoDiscountFor(
        "50% now, balance before session 2",
        "Loyalty — existing package patient",
        "0",
      ),
      "15",
    );
    assert.equal(autoDiscountFor("Per session", "Camp / promotional", "25"), "10");
  });

  test("keeps the amount typed for a Director-approved special", () => {
    assert.equal(
      autoDiscountFor("Per session", DIRECTOR_SPECIAL_DISCOUNT_REASON, "40"),
      "40",
    );
  });
});

describe("rupee formatting", () => {
  test("groups in the Indian system", () => {
    assert.equal(formatRupees(57348), "₹57,348");
    assert.equal(formatRupees(0), "₹0");
  });
});

test("a Director can approve a provisional plan from the plan row", () => {
  const source = readFileSync(
    new URL("./JourneyAdvisedPlans.tsx", import.meta.url),
    "utf8",
  );
  // The role the API checks, not a permission every physician also holds.
  assert.match(source, /isTenantAdminRoleName\(user\.role\?\.name\)/);
  assert.match(source, /plan\.status === "PROVISIONAL" && canApprove/);
  assert.match(source, /approveAdvisedPlan\(patientId, plan\.id\)/);
});
