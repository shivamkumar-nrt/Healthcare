import assert from "node:assert/strict";
import test from "node:test";

import { VOUCHER_WRITE_PERMISSION, voucherLineProblem, voucherPermissionHelp } from "./vouchers";

/**
 * "Permission denied" after filling in a whole voucher.
 *
 * The screen offered New voucher to every role that can read the books; the API
 * lets only the payment permission write one. The Pharmacist role on 18 Sep
 * held the read permission and not the write one.
 */

test("the write permission is the one the API enforces, not the read one", () => {
  // pharmacy-accounting.controller.ts: create, post, cancel and verify.
  assert.equal(VOUCHER_WRITE_PERMISSION, "tenant:pharmacy.billing:payment");
  assert.notEqual(VOUCHER_WRITE_PERMISSION, "tenant:pharmacy.accounting:read");
});

test("the refusal names the role and exactly where the permission is granted", () => {
  const help = voucherPermissionHelp("Pharmacist");
  assert.match(help, /^The Pharmacist role can view vouchers but not create or post them\./);
  assert.match(help, /Team → Roles → edit Pharmacist → Pharmacy → Pharmacy Billing → Payment/);
  assert.match(voucherPermissionHelp(null), /^Your role can view vouchers/);
});

test("a voucher that only touches one ledger is refused before it is sent", () => {
  // Debit Cash in Hand 1000, credit Cash in Hand 1000: balanced, and a no-op.
  const sameLedger = [
    { ledgerAccountId: "cash", debit: 1000, credit: 0 },
    { ledgerAccountId: "cash", debit: 0, credit: 1000 },
  ];
  assert.match(voucherLineProblem(sameLedger) ?? "", /same ledger/);

  const expense = [
    { ledgerAccountId: "supplies-expense", debit: 1000, credit: 0 },
    { ledgerAccountId: "cash", debit: 0, credit: 1000 },
  ];
  assert.equal(voucherLineProblem(expense), null);
});

test("an empty line does not count as a second ledger", () => {
  const lines = [
    { ledgerAccountId: "cash", debit: 1000, credit: 0 },
    { ledgerAccountId: "cash", debit: 0, credit: 1000 },
    { ledgerAccountId: "rent", debit: 0, credit: 0 },
  ];
  assert.match(voucherLineProblem(lines) ?? "", /same ledger/);
});
