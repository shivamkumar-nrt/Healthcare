import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

/**
 * Subscription > Payment Methods (QA A187, A188).
 *
 * The card itself is only ever typed into Razorpay's checkout window. Our page
 * used to collect card number / expiry / CVV as well, validate them and throw
 * them away - which put the page in card-security scope for nothing and said
 * "stored securely" about details it never stored. And "Update Card" opened
 * the add-card checkout, leaving the clinic with a second card.
 */
const pageSource = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/features/subscription/SubscriptionManagementPage.tsx",
  ),
  "utf8",
);
const serviceSource = readFileSync(
  join(process.cwd(), "src/services/tenant-subscription.service.ts"),
  "utf8",
);

describe("the add card panel hands the card to Razorpay", () => {
  test("collects no card details on our page", () => {
    assert.doesNotMatch(pageSource, /addCardForm/);
    assert.doesNotMatch(pageSource, /register\("(cardNumber|expiry|cvv|holderName)"\)/);
    assert.doesNotMatch(pageSource, />\s*Card Number\s*</);
    assert.doesNotMatch(pageSource, />\s*CVV\s*</);
    assert.doesNotMatch(pageSource, /MM\/YY/);
    assert.doesNotMatch(pageSource, /1234 5678 9012 3456/);
    assert.doesNotMatch(pageSource, /PasswordInput/);
  });

  test("does not claim to store the card", () => {
    assert.doesNotMatch(pageSource, /stored\s+securely/);
    assert.doesNotMatch(pageSource, /encrypted\s+and/);
  });

  test("the local card schema is gone with the fields", () => {
    assert.doesNotMatch(pageSource, /add-card\.schema/);
    const dir = join(process.cwd(), "src/components/tenant/features/subscription");
    assert.equal(existsSync(join(dir, "add-card.schema.ts")), false);
    assert.equal(existsSync(join(dir, "add-card.schema.test.ts")), false);
  });

  test("explains Razorpay and opens its checkout", () => {
    assert.match(pageSource, /Add New Card/);
    assert.match(pageSource, /securely through Razorpay/);
    assert.match(pageSource, /onClick=\{handleAddPaymentMethod\}/);
    assert.match(pageSource, /Continue to Razorpay/);
  });
});

describe("Replace card swaps the card instead of adding one", () => {
  test("the menu action is labelled Replace card", () => {
    assert.match(pageSource, /Replace card/);
    assert.doesNotMatch(pageSource, /Update Card/);
  });

  test("it is wired to its own handler, not the add-card one", () => {
    assert.match(pageSource, /onClick=\{\(\) => handleReplacePaymentMethod\(pm\)\}/);
    const handler = pageSource.slice(
      pageSource.indexOf("const handleReplacePaymentMethod"),
    );
    assert.match(handler, /createPaymentMethodSetupOrder\(\)/);
    assert.match(handler, /launchSubscriptionCheckout\(/);
    assert.match(handler, /tenantSubscriptionService\.replacePaymentMethod\(\s*method\.id,/);
    // Replacing must never fall back to adding a second card.
    const body = handler.slice(0, handler.indexOf("\n  };"));
    assert.doesNotMatch(body, /verifyPaymentMethod\(/);
  });

  test("the service posts the verification to the card's replace endpoint", () => {
    assert.match(
      serviceSource,
      /`\/billing\/subscription\/payment-methods\/\$\{id\}\/replace`/,
    );
    assert.match(
      serviceSource,
      /replacePaymentMethod: \(id: string, payload: VerifyPaymentMethodPayload\)/,
    );
  });
});
