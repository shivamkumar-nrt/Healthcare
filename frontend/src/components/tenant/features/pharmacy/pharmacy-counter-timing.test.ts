import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  COUNTER_BILL_BUDGET_SECONDS,
  estimateBillSeconds,
  prescriptionSaleSteps,
  typedSearchSaleSteps,
  walkInSaleSteps,
} from "./pharmacy-counter-timing";

/**
 * §14.4's acceptance criterion, as a regression guard.
 *
 * This is a model, not a stopwatch — a real UAT run with a real pharmacist is
 * still the acceptance, and the DPR says so. What the model buys is that the
 * day somebody adds a confirmation dialog to the dispense path, the budget
 * fails in CI rather than in a queue.
 */
describe("a four-item bill fits inside the minute", () => {
  test("from a prescription — the path the EMR queue exists to make fast", () => {
    const estimate = estimateBillSeconds(prescriptionSaleSteps(4));
    assert.ok(
      estimate.withinBudget,
      `prescription sale modelled at ${estimate.totalSeconds}s, heaviest step "${estimate.breakdown[0]?.label}"`,
    );
    // Comfortably, not marginally. A path that only just fits has no room for
    // the next feature somebody adds to it.
    assert.ok(estimate.totalSeconds < 20);
  });

  test("as a walk-in with a scanner", () => {
    const estimate = estimateBillSeconds(walkInSaleSteps(4));
    assert.ok(
      estimate.withinBudget,
      `walk-in sale modelled at ${estimate.totalSeconds}s, heaviest step "${estimate.breakdown[0]?.label}"`,
    );
  });

  // The one that breaks first, and what happens the day the scanner's
  // battery dies.
  test("typed from scratch, with no barcode on anything", () => {
    const estimate = estimateBillSeconds(typedSearchSaleSteps(4));
    assert.ok(
      estimate.withinBudget,
      `typed sale modelled at ${estimate.totalSeconds}s, heaviest step "${estimate.breakdown[0]?.label}"`,
    );
  });
});

describe("estimateBillSeconds", () => {
  test("names the heaviest step first, so a failure points at what grew", () => {
    const estimate = estimateBillSeconds([
      { kind: "keystroke", count: 1, label: "Small" },
      { kind: "checkoutRoundTrip", count: 4, label: "Large" },
    ]);
    assert.equal(estimate.breakdown[0].label, "Large");
  });

  test("reports the budget it judged against", () => {
    assert.equal(
      estimateBillSeconds([]).budgetSeconds,
      COUNTER_BILL_BUDGET_SECONDS,
    );
  });

  test("treats a negative count as no work rather than as a credit", () => {
    const estimate = estimateBillSeconds([
      { kind: "keystroke", count: -10, label: "Nonsense" },
    ]);
    assert.equal(estimate.totalSeconds, 0);
  });

  test("fails a budget that has genuinely been exceeded", () => {
    const estimate = estimateBillSeconds(
      [{ kind: "checkoutRoundTrip", count: 100, label: "Far too much" }],
      60,
    );
    assert.equal(estimate.withinBudget, false);
  });
});

describe("the steps mirror what the counter actually does", () => {
  // The prescription path fills the cart in one action — that is the whole
  // reason the EMR queue exists, and it is why this fits at all.
  test("a prescription sale does not pick items one at a time", () => {
    const steps = prescriptionSaleSteps(4);
    assert.ok(
      steps.some((step) => step.label.includes("Fill the cart")),
    );
    assert.ok(!steps.some((step) => step.kind === "searchWait"));
  });

  // Batches are FEFO-resolved server-side. A per-line batch pick would be
  // four more clicks and is exactly the kind of regression this catches.
  test("no per-line batch selection on any modelled path", () => {
    for (const steps of [
      prescriptionSaleSteps(4),
      walkInSaleSteps(4),
      typedSearchSaleSteps(4),
    ]) {
      assert.ok(!steps.some((step) => /batch pick/i.test(step.label)));
    }
  });

  test("cost scales with the number of items, not with a fixed guess", () => {
    const four = estimateBillSeconds(typedSearchSaleSteps(4)).totalSeconds;
    const eight = estimateBillSeconds(typedSearchSaleSteps(8)).totalSeconds;
    assert.ok(eight > four);
  });
});
