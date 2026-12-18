import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  fetchAllInvoicePages,
  INVOICE_LIST_MAX_PAGES,
  mergeFirstInvoicePage,
} from "./invoice-list-pages.ts";

const pages = (count: number) => async (page: number) => ({
  data: [`invoice-${page}`],
  meta: { totalPages: count },
});

test("#153 every page is read, so invoices past the first 100 are listed", async () => {
  assert.deepEqual(await fetchAllInvoicePages(pages(3)), [
    "invoice-1",
    "invoice-2",
    "invoice-3",
  ]);
});

test("#153 one page asks for nothing more", async () => {
  let calls = 0;
  await fetchAllInvoicePages(async (page) => {
    calls += 1;
    return pages(1)(page);
  });
  assert.equal(calls, 1);
});

test("#153 a clinic beyond the ceiling is capped, not looped forever", async () => {
  const rows = await fetchAllInvoicePages(pages(INVOICE_LIST_MAX_PAGES + 5));
  assert.equal(rows.length, INVOICE_LIST_MAX_PAGES);
});

test("#153 a quiet refresh updates recent bills and keeps the older ones", () => {
  const merged = mergeFirstInvoicePage(
    [
      { id: "b", status: "Pending" },
      { id: "a", status: "Paid" },
    ],
    [
      { id: "c", status: "Pending" },
      { id: "b", status: "Paid" },
    ],
  );
  assert.deepEqual(merged, [
    { id: "c", status: "Pending" },
    { id: "b", status: "Paid" },
    { id: "a", status: "Paid" },
  ]);
});

test("#153 the list page uses them instead of stopping at 100", () => {
  const source = readFileSync(
    new URL("./InvoicesListPage.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /fetchAllInvoicePages\(/);
  assert.match(source, /mergeFirstInvoicePage\(/);
});
