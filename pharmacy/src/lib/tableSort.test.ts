import assert from "node:assert/strict";
import test from "node:test";

import { ariaSort, sortParam, toggleSort } from "./tableSort";
import type { SortDirections, TableSort } from "./tableSort";

/**
 * The header-click rule, pinned here because getting it wrong is silent: a
 * table that always opens a column ascending looks like it sorted correctly
 * and answers the wrong question.
 */

type Column = "name" | "totalOrders" | "lastOrderDate";

const directions: SortDirections<Column> = {
  name: "ASC",
  totalOrders: "DESC",
  lastOrderDate: "DESC",
};

const byName: TableSort<Column> = { column: "name", direction: "ASC" };

test("clicking the sorted column flips its direction", () => {
  const flipped = toggleSort(byName, "name", directions);
  assert.deepEqual(flipped, { column: "name", direction: "DESC" });
  assert.deepEqual(toggleSort(flipped, "name", directions), byName);
});

test("a new column opens at its own natural direction, not always ascending", () => {
  // Most orders first, and the most recent purchase first - ascending would
  // top the table with the distributors nobody has bought from.
  assert.deepEqual(toggleSort(byName, "totalOrders", directions), {
    column: "totalOrders",
    direction: "DESC",
  });
  assert.deepEqual(toggleSort(byName, "lastOrderDate", directions), {
    column: "lastOrderDate",
    direction: "DESC",
  });
  // And text still opens A to Z.
  assert.deepEqual(
    toggleSort({ column: "totalOrders", direction: "DESC" }, "name", directions),
    byName,
  );
});

test("the sort travels to the API in the paginate wire format", () => {
  assert.equal(sortParam(byName), "name:ASC");
  assert.equal(sortParam({ column: "totalOrders", direction: "DESC" }), "totalOrders:DESC");
});

test("only the sorted column claims an order to a screen reader", () => {
  assert.equal(ariaSort(byName, "name"), "ascending");
  assert.equal(ariaSort({ column: "name", direction: "DESC" }, "name"), "descending");
  assert.equal(ariaSort(byName, "totalOrders"), "none");
});
