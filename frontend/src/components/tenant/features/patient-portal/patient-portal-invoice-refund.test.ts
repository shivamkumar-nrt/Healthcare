import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient invoice detail page renders refund status details", () => {
  const filePath = path.join(import.meta.dirname, "PatientInvoiceDetailPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /buildPatientPortalRefundSummary\(/);
  assert.match(source, /Refund Status/);
  assert.match(source, /isPatientPortalRefundState/);
});

test("patient appointment detail page surfaces refund summaries for linked invoices", () => {
  const filePath = path.join(
    import.meta.dirname,
    "PatientAppointmentDetailPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /buildPatientPortalRefundSummary\(/);
  assert.match(source, /refundRequestedDate/);
  assert.match(source, /refundProcessedDate/);
});

test("patient invoices list page shows refund summaries in invoice rows", () => {
  const filePath = path.join(import.meta.dirname, "PatientInvoicesPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /buildPatientPortalRefundSummary\(/);
  // Computed is not enough — the row has to print it, and the status it
  // qualifies, next to the amount.
  assert.match(source, /\{refundSummary\s*\n?\s*\?\s*` · \$\{refundSummary\}`/);
  assert.match(source, /\{inv\.status\}/);
  assert.match(source, /getPatientPortalInvoiceTone\(inv\.status\)/);
});
