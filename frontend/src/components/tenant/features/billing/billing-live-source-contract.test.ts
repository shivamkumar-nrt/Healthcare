import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const billingDir = import.meta.dirname;
const frontendSrc = path.resolve(billingDir, "../../../..");
const billingServicePath = path.join(frontendSrc, "services", "billing.service.ts");

test("billing service uses relative live invoice export and create endpoints", () => {
  const source = fs.readFileSync(billingServicePath, "utf8");

  assert.match(source, /clientApi<BillingServiceItem\[\]>\("\/billing\/invoices\/service-items"/);
  assert.match(source, /clientApi<BillingInvoice>\("\/billing\/invoices",/);
  assert.match(source, /clientApi<\{\s*fileName: string;\s*contentType: string;\s*base64: string;/);
  assert.match(source, /"\/billing\/invoices\/export", \{\s*method: "POST"/);
  assert.match(source, /clientApi<BillingInvoice>\(`\/billing\/invoices\/\$\{id\}\/send`/);
  assert.doesNotMatch(source, /https?:\/\//);
});

test("billing invoice creator loads live patients doctors service items and saves through service", () => {
  const source = fs.readFileSync(path.join(billingDir, "CreateInvoicePage.tsx"), "utf8");

  assert.match(source, /appointmentsService\.getAppointmentPatients\(/);
  assert.match(source, /appointmentsService\.getAppointmentDoctors\(/);
  assert.match(source, /billingService\.getServiceItems\(/);
  assert.match(source, /settingsService\.getGeneralSettings\(/);
  assert.match(source, /billingService\.createInvoice\(/);
  assert.doesNotMatch(source, /\bmockPatients\b/);
  assert.doesNotMatch(source, /\bmockDoctors\b/);
  assert.doesNotMatch(source, /Math\.random/);
  assert.doesNotMatch(source, /Invoice saved as draft!/);
  assert.doesNotMatch(source, /Invoice generated successfully!/);
});

test("billing list and detail send/export actions call live service methods", () => {
  const listSource = fs.readFileSync(path.join(billingDir, "InvoicesListPage.tsx"), "utf8");
  const detailSource = fs.readFileSync(path.join(billingDir, "ViewInvoicePage.tsx"), "utf8");

  // Exactly the rows the list shows under its filters (A198 follow-up).
  assert.match(
    listSource,
    /billingService\.exportInvoices\(\s*filteredInvoices\.map\(\(invoice\) => invoice\.id\),?\s*\)/,
  );
  assert.match(listSource, /billingService\.sendInvoiceToPatient\(/);
  assert.match(detailSource, /billingService\.sendInvoiceToPatient\(/);
  assert.doesNotMatch(listSource, /Export started/);
  assert.doesNotMatch(detailSource, /onClick: \(\) => toast\.success\("Invoice sent to patient"\)/);
});

test("billing screens refetch when the header branch changes", () => {
  for (const file of ["BillingDashboardPage.tsx", "InvoicesListPage.tsx", "CreateInvoicePage.tsx"]) {
    const source = fs.readFileSync(path.join(billingDir, file), "utf8");
    assert.match(source, /const activeBranchId = activeBranch\?\.id \?\? null;/, file);
    assert.match(source, /\}, \[[^\]]*activeBranchId\]\);/, file);
  }
});

test("invoice creator links the invoice to a patient visit and never re-bills one", () => {
  const service = fs.readFileSync(billingServicePath, "utf8");
  assert.match(service, /`\/billing\/invoices\/billable-visits\?\$\{params\.toString\(\)\}`/);

  const source = fs.readFileSync(path.join(billingDir, "CreateInvoicePage.tsx"), "utf8");
  assert.match(source, /billingService\.getBillableVisits\(selectedPatient\)/);
  assert.match(source, /appointmentId: selectedVisit\?\.kind === "appointment"/);
  assert.match(source, /procedureBookingId: selectedVisit\?\.kind === "procedure"/);
  assert.match(source, /if \(selectedVisit\?\.invoice\) \{/);
  assert.match(source, /navigateTo\(`\/billing\/invoices\/\$\{selectedVisit\.invoice\?\.id\}`\)/);
});
