import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * The payment gate failed to hydrate: "Refresh Status" shows only to a role
 * that may pay, and the browser reads that role from its permission cache on
 * the first render while the server, which has no such cache, never does. The
 * server drew no button where the browser drew one, and React rebuilt the page.
 * The permission now counts only once the page is running in the browser.
 */
const source = readFileSync(new URL("./PendingPaymentGatePage.tsx", import.meta.url), "utf8");

test("the pay permission is not read until the page has hydrated", () => {
  assert.match(source, /useSyncExternalStore\(/);
  assert.match(source, /const canPay =\s*hydrated &&/);
});
