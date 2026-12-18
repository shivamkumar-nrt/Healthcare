import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const source = readFileSync(
  new URL("./subscription-add-ons.service.ts", import.meta.url),
  "utf8",
);

describe("subscriptionAddOnsService contract", () => {
  test("uses relative admin subscription add-on endpoints", () => {
    assert.match(source, /AddOnCatalog/);
    assert.match(source, /SubscriptionAddOns/);
    assert.match(source, /SubscriptionAddOnBySlug/);
    assert.doesNotMatch(source, /https?:\/\//);
    assert.doesNotMatch(source, /tenantId/);
  });

  test("keeps slug create-only in update payload", () => {
    assert.match(
      source,
      /payload: Omit<SubscriptionAddOnCatalogPayload, "slug">/,
    );
  });
});
