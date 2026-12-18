import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const subscriptionDir = import.meta.dirname;

test("subscription contact sales creates a live support ticket", () => {
  const source = fs.readFileSync(
    path.join(subscriptionDir, "SubscriptionManagementPage.tsx"),
    "utf8",
  );

  assert.match(source, /supportTicketsService\.createTicket\(/);
  assert.match(source, /Sales request created as/);
  assert.doesNotMatch(source, /Sales team contacted/);
});
