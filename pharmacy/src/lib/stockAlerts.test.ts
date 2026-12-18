import assert from "node:assert/strict";
import test from "node:test";

import { STOCK_ALERT_STATUSES, stockAlertCount, stockAlertFilter } from "./pharmacyApi";
import type { MedicineSummary } from "./pharmacyApi";

/**
 * The bell's number and the list it opens are the same set.
 *
 * The bell counted low + out + near expiry and linked to a page that ignored
 * its filter, so "3" opened 49 batches. And an expired pack still on the
 * shelf - the most urgent alert - counted nowhere. On 18 Sep that was
 * Glutathione 600mg Injection, 48 units expired on 17 Jul.
 */

const summary = (overrides: Partial<MedicineSummary> = {}): MedicineSummary => ({
  total: 53,
  inStock: 48,
  lowStock: 0,
  outOfStock: 2,
  nearExpiry: 2,
  expired: 1,
  inventoryValue: 0,
  totalStockQty: 0,
  warehouseStockQty: 0,
  pharmacyStockQty: 0,
  ...overrides,
});

test("the bell counts expired items with the other three alerts", () => {
  assert.equal(stockAlertCount(summary()), 5);
});

test("a server that predates the expired count still gives a number", () => {
  const older: MedicineSummary = summary();
  delete older.expired;
  assert.equal(stockAlertCount(older), 4);
  assert.equal(stockAlertCount(null), null);
});

test("the list the bell opens filters on exactly the statuses it counts", () => {
  assert.deepEqual(stockAlertFilter(), {
    "filter.status": "$in:Low Stock,Out of Stock,Near Expiry,Expired",
  });
  // One status per summary field the count adds up.
  assert.deepEqual([...STOCK_ALERT_STATUSES].sort(), [
    "Expired",
    "Low Stock",
    "Near Expiry",
    "Out of Stock",
  ]);
});
