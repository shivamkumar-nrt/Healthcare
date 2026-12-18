import assert from "node:assert/strict";
import test from "node:test";

import { settleTender, tenderPlan } from "./tender";

/**
 * The payment window takes the mode picked on the billing screen.
 *
 * Picking UPI and pressing F4 opened a window holding the whole bill as cash,
 * so the receipt said Cash while the sale said UPI. And a wallet bill tendered
 * the full amount on top of the advance, which the server always refused.
 */

test("the window opens on the tender picked on the screen, for the whole bill", () => {
  for (const mode of ["Cash", "UPI", "Card"] as const) {
    assert.deepEqual(tenderPlan(mode, 2616, null), {
      dueNow: 2616,
      walletApplied: 0,
      defaultMethod: mode,
      isCredit: false,
    });
  }
});

test("wallet applies the advance first and asks only for the rest", () => {
  assert.deepEqual(tenderPlan("Wallet", 2616, 1000), {
    dueNow: 1616,
    walletApplied: 1000,
    defaultMethod: "Cash",
    isCredit: false,
  });
  // An advance bigger than the bill settles it with nothing to collect.
  assert.equal(tenderPlan("Wallet", 500, 1000).dueNow, 0);
  assert.equal(tenderPlan("Wallet", 500, 1000).walletApplied, 500);
  // No balance known: nothing applied, the whole bill is collected.
  assert.equal(tenderPlan("Wallet", 500, null).dueNow, 500);
});

test("credit collects nothing now", () => {
  const plan = tenderPlan("Credit", 2616, 1000);
  assert.equal(plan.isCredit, true);
  assert.equal(plan.dueNow, 0);
  assert.equal(plan.walletApplied, 0);
});

test("a UPI payment is recorded as UPI, with its reference", () => {
  const settled = settleTender([{ method: "UPI", amount: 2616, referenceNo: "UTR123" }], 2616, "UPI");
  assert.ok(!("error" in settled));
  assert.equal(settled.paymentMethod, "UPI");
  assert.equal(settled.paidAmount, 2616);
  assert.deepEqual(settled.payments, [{ method: "UPI", amount: 2616, referenceNo: "UTR123" }]);
});

test("change comes out of the cash, and the sale records what was kept", () => {
  // 3,000 handed over for a 2,616 bill: 384 back, 2,616 kept.
  const settled = settleTender([{ method: "Cash", amount: 3000 }], 2616, "Cash");
  assert.ok(!("error" in settled));
  assert.equal(settled.changeDue, 384);
  assert.equal(settled.paidAmount, 2616);
  assert.deepEqual(settled.payments, [{ method: "Cash", amount: 2616 }]);
  assert.equal(settled.totalTendered, 3000);
});

test("a split records each tender, and the sale's method is the one that carried most", () => {
  const settled = settleTender(
    [
      { method: "Cash", amount: 616 },
      { method: "UPI", amount: 2000 },
    ],
    2616,
    "Cash",
  );
  assert.ok(!("error" in settled));
  assert.equal(settled.paymentMethod, "UPI");
  assert.equal(settled.paidAmount, 2616);
  assert.equal(settled.payments.length, 2);
});

test("a short tender is refused, and so is change from a card", () => {
  const short = settleTender([{ method: "Cash", amount: 2000 }], 2616, "Cash");
  assert.ok("error" in short && /Short by/.test(short.error));

  const overCard = settleTender([{ method: "Card", amount: 3000 }], 2616, "Card");
  assert.ok("error" in overCard && /only be given from cash/.test(overCard.error));
});

test("nothing to collect settles with no tender at all", () => {
  // Wallet covered the bill.
  const settled = settleTender([], 0, "Cash");
  assert.ok(!("error" in settled));
  assert.equal(settled.paidAmount, 0);
  assert.deepEqual(settled.payments, []);
  assert.equal(settled.paymentMethod, "Cash");
});

test("a split in paise is sent to the paisa, not as a float the API refuses", () => {
  // 100.10 + 200.20 is 300.29999999999995 in floating point; the API allows two
  // decimal places and refused the whole bill.
  const settled = settleTender(
    [
      { method: "Cash", amount: 100.1 },
      { method: "UPI", amount: 200.2 },
    ],
    300.3,
    "Cash",
  );
  assert.ok(!("error" in settled));
  assert.equal(settled.paidAmount, 300.3);
  assert.equal(settled.changeDue, 0);
});

test("a short tender leaves the rest owing only where a due is allowed", () => {
  const refused = settleTender([{ method: "Cash", amount: 100 }], 250, "Cash");
  assert.ok("error" in refused);

  const settled = settleTender([{ method: "UPI", amount: 100, referenceNo: "UTR1" }], 250, "Cash", {
    allowDue: true,
  });
  assert.ok(!("error" in settled));
  assert.equal(settled.paidAmount, 100);
  assert.equal(settled.leftDue, 150);
  assert.equal(settled.changeDue, 0);
  assert.equal(settled.paymentMethod, "UPI");
});

test("a full tender leaves nothing owing even where a due is allowed", () => {
  const settled = settleTender([{ method: "Cash", amount: 300 }], 250, "Cash", { allowDue: true });
  assert.ok(!("error" in settled));
  assert.equal(settled.leftDue, 0);
  assert.equal(settled.changeDue, 50);
  assert.equal(settled.paidAmount, 250);
});
