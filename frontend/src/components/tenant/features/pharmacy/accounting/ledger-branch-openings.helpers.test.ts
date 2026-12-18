import assert from "node:assert/strict";
import test from "node:test";

import { branchOpeningSchema } from "./ledger-branch-openings.helpers";

test("a branch opening takes a blank or a non-negative amount of up to 2 decimals", () => {
  for (const openingBalance of ["", "0", "2500", "2500.5", " 2500.50 "]) {
    assert.equal(
      branchOpeningSchema.safeParse({ openingBalance, openingBalanceType: "Dr" }).success,
      true,
      openingBalance,
    );
  }
  for (const openingBalance of ["-1", "2500.555", "abc", "1e3"]) {
    assert.equal(
      branchOpeningSchema.safeParse({ openingBalance, openingBalanceType: "Dr" }).success,
      false,
      openingBalance,
    );
  }
});

test("the side is Dr or Cr only", () => {
  assert.equal(
    branchOpeningSchema.safeParse({ openingBalance: "1", openingBalanceType: "Cr" }).success,
    true,
  );
  assert.equal(
    branchOpeningSchema.safeParse({ openingBalance: "1", openingBalanceType: "X" }).success,
    false,
  );
});
