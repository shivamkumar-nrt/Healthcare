import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("billing invoice list uses permission-gated refund actions", () => {
  const filePath = path.join(import.meta.dirname, "InvoicesListPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /useAuth\(\)/);
  assert.match(source, /tenant:finance\.billing:refund/);
  assert.match(source, /billingService\.processRefund\(/);
  assert.match(source, /billingService\.rejectRefund\(/);
  assert.match(source, /Refund Pending/);
});

test("billing invoice detail page exposes refund process and reject dialogs", () => {
  const filePath = path.join(import.meta.dirname, "ViewInvoicePage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /buildInvoiceRefundSummary\(/);
  assert.match(source, /billingService\.processRefund\(/);
  assert.match(source, /billingService\.rejectRefund\(/);
  assert.match(source, /Refund Summary/);
});
