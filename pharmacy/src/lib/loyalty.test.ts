import assert from "node:assert/strict";
import test from "node:test";

import { money } from "./format";
import { convertAllPrompt, loyaltyChip, type LoyaltyStatement } from "./loyalty";

const statement = (overrides: Partial<LoyaltyStatement> = {}, terms: Partial<LoyaltyStatement["terms"]> = {}) => ({
  patientId: "p-1",
  balance: 120,
  valueInRupees: 120,
  entries: [],
  ...overrides,
  terms: { enabled: true, rupeesPerPoint: 100, pointValue: 1, minRedeemPoints: 50, ...terms },
});

test("the counter shows the points and what they are worth, only while the scheme is on", () => {
  assert.equal(loyaltyChip(statement()), `120 points · ${money(120)}`);
  assert.equal(loyaltyChip(statement({ balance: 1, valueInRupees: 1 })), `1 point · ${money(1)}`);
  assert.equal(loyaltyChip(statement({}, { enabled: false })), null);
  assert.equal(loyaltyChip(null), null);
});

test("converting is offered only when every point can go", () => {
  assert.match(convertAllPrompt(statement()) ?? "", /Convert 120 points/);
  assert.equal(convertAllPrompt(statement({ balance: 40, valueInRupees: 40 })), null);
  assert.equal(convertAllPrompt(statement({ balance: 0, valueInRupees: 0 })), null);
  assert.equal(convertAllPrompt(statement({ valueInRupees: 0 }, { pointValue: 0 })), null);
  assert.equal(convertAllPrompt(statement({}, { enabled: false })), null);
});
