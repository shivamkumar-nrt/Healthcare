import assert from "node:assert/strict";
import test from "node:test";

import { clampPage, pageCount, pageRange, pageSlice, pageWindow } from "./pagination";
import { categoryFilter, inventoryApi, recentSupplierPurchases } from "./pharmacyApi";
import type { SupplierPurchaseHistory } from "./pharmacyApi";

/**
 * Every list in the app pages through the same arithmetic, so the edges are
 * pinned here once: the empty list, the partial last page, a page that no
 * longer exists because the list shrank.
 */

const rows = Array.from({ length: 53 }, (_, index) => index + 1);

test("an empty list is one empty page, never page 1 of 0", () => {
  assert.equal(pageCount(0, 25), 1);
  assert.deepEqual(pageSlice([], 1, 25), []);
  assert.deepEqual(pageRange(1, 25, 0), { from: 0, to: 0 });
});

test("the last page carries the remainder", () => {
  assert.equal(pageCount(53, 25), 3);
  assert.deepEqual(pageSlice(rows, 3, 25), [51, 52, 53]);
  assert.deepEqual(pageRange(3, 25, 53), { from: 51, to: 53 });
});

test("a page that no longer exists shows the last real page, not an empty one", () => {
  // Page 5 was open when a filter cut the list to 53 rows.
  assert.equal(clampPage(5, 53, 25), 3);
  assert.deepEqual(pageSlice(rows, 5, 25), [51, 52, 53]);
  assert.equal(clampPage(0, 53, 25), 1);
  assert.equal(clampPage(Number.NaN, 53, 25), 1);
});

test("each page holds exactly its own rows", () => {
  const seen = [1, 2, 3].flatMap((page) => pageSlice(rows, page, 25));
  assert.deepEqual(seen, rows);
  assert.deepEqual(pageRange(2, 25, 53), { from: 26, to: 50 });
});

test("page buttons keep the ends and the neighbours, and skip the rest", () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(1, 4), [1, 2, 3, 4]);
  assert.deepEqual(pageWindow(6, 12), [1, "gap", 5, 6, 7, "gap", 12]);
  assert.deepEqual(pageWindow(1, 12), [1, 2, "gap", 12]);
  assert.deepEqual(pageWindow(12, 12), [1, "gap", 11, 12]);
});

test("a gap never hides just one page", () => {
  // "1 … 3" would hide only page 2; it is cheaper to show it.
  assert.deepEqual(pageWindow(4, 12), [1, 2, 3, 4, 5, "gap", 12]);
  assert.deepEqual(pageWindow(9, 12), [1, "gap", 8, 9, 10, 11, 12]);
});

// ---------------------------------------------------------- server filters

test("a category tab filters the catalogue on the server, not the page in hand", () => {
  assert.deepEqual(categoryFilter("Tablet"), { "filter.category": "$eq:Tablet" });
  assert.deepEqual(categoryFilter("  Face Wash "), { "filter.category": "$eq:Face Wash" });
  // "All products" adds no filter at all.
  assert.deepEqual(categoryFilter(null), {});
  assert.deepEqual(categoryFilter("  "), {});
});

test("the supplier panel can page through every purchase, not just the latest eight", () => {
  const orders = Array.from({ length: 11 }, (_, index) => ({
    id: `po-${index}`,
    code: `PO-${index}`,
    orderDate: `2026-09-${String(index + 1).padStart(2, "0")}`,
    totalAmount: 100,
  }));
  const history = { orders, bills: [] } as unknown as SupplierPurchaseHistory;

  assert.equal(recentSupplierPurchases(history).length, 8);
  const all = recentSupplierPurchases(history, Number.POSITIVE_INFINITY);
  assert.equal(all.length, 11);
  assert.equal(all[0].label, "PO-10");
});

test("the stock register asks for page 1 without naming it, and names every later page", async (t) => {
  // The API refuses a query field it does not know, so a server that predates
  // paging must still answer the first page.
  const requested: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = new URL(String(input), "http://counter.test");
    requested.push(url.search);
    return new Response(
      JSON.stringify({
        statusCode: 200,
        message: "ok",
        data: { rows: [], summary: [], totalCount: 0, truncated: false },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  });

  await inventoryApi.batchRegister({ limit: 25, page: 1 });
  await inventoryApi.batchRegister({ limit: 25, page: 3 });

  assert.equal(new URLSearchParams(requested[0]).has("page"), false);
  assert.equal(new URLSearchParams(requested[0]).get("limit"), "25");
  assert.equal(new URLSearchParams(requested[1]).get("page"), "3");
});
