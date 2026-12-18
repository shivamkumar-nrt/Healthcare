import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/*
 * GST & Taxes (04-11-2026): wherever GST is charged the rate comes from the
 * General Settings tax master, never from a typed or hardcoded number.
 */
const features = path.resolve(import.meta.dirname, "..");
const read = (relative: string) =>
  fs.readFileSync(path.join(features, relative), "utf8");

describe("General Settings has a GST & Taxes section", () => {
  const page = read("settings/TenantGeneralSettings.tsx");
  const section = read("settings/TaxRatesSettings.tsx");

  test("shows it, editable only with the settings update right", () => {
    assert.match(page, /GST &amp; Taxes/);
    assert.match(page, /<TaxRatesSettings canEdit=\{canUpdateSettings\} \/>/);
  });

  test("never submits the settings form it sits in", () => {
    // [^>] spans lines, so a button written over several lines is one match.
    const buttons = section.match(/<Button\b[^>]*>/g) ?? [];
    assert.ok(buttons.length > 0);
    for (const button of buttons) {
      assert.match(button, /type="button"/, button);
    }
  });

  test("asks before deactivating or deleting a tax", () => {
    assert.match(section, /confirmAction\(\{\s*title: `Deactivate/);
    assert.match(section, /confirmAction\(\{ title: `Delete/);
  });
});

describe("every GST field picks from the tax master", () => {
  test("the service and procedure catalogue editor", () => {
    const editor = read("services/ServiceCatalogueEditor.tsx");
    assert.match(editor, /<TaxRateSelect/);
    assert.match(editor, /onPick=\{\(rate\) => onChange\(taxTermsOf\(rate\)\)\}/);
    assert.doesNotMatch(editor, /SERVICE_GST_RATES\.map/);
    assert.doesNotMatch(editor, /Exempt — clinical service/);
  });

  test("the full procedure form", () => {
    const form = read("procedures/AddProcedurePage.tsx");
    assert.match(form, /<TaxRateSelect/);
    assert.match(form, /setValue\("taxRateId", terms\.taxRateId/);
    assert.doesNotMatch(form, /\{\.\.\.register\("gstPercent"\)\}/);
  });

  test("each procedure purchase order line", () => {
    const order = read("procedures/AddProcedurePurchaseOrderPage.tsx");
    assert.match(order, /<TaxRateSelect/);
    assert.doesNotMatch(order, /register\(`items\.\$\{index\}\.gstPercent`\)/);
  });

  // GST on every patient bill (04-11-2026): masters that had none.
  test("the lab test form", () => {
    const form = read("lab/AddTestPage.tsx");
    assert.match(form, /<TaxRateSelect[^>]*ariaLabel="GST"/);
    assert.match(form, /taxRateId: test\.taxRateId \?\? null/);
    assert.match(form, /taxRateId: values\.taxRateId \?\? null/);
  });

  test("each consultation type in the staff wizard", () => {
    const step = read("team/staff-wizard/StaffBookingStep.tsx");
    assert.match(step, /<TaxRateSelect[^>]*ariaLabel=\{`GST for/);
  });

  test("the invoice view shows each line's GST and CGST/SGST", () => {
    const view = read("billing/ViewInvoicePage.tsx");
    assert.match(view, /invoiceTaxRows\(invoice\)/);
    assert.match(view, /item\.gstPercent/);
    assert.doesNotMatch(view, /Tax \(\{invoice\.taxPercent\}%\)/);
    const quick = read("billing/components/QuickViewInvoice.tsx");
    assert.match(quick, /invoiceTaxRows\(inv\)/);
    assert.doesNotMatch(quick, /Tax \(\{inv\.taxPercent\}%\)/);
  });

  // GST on every patient bill (04-11-2026): each line its own tax.
  test("the manual invoice, a tax on every line", () => {
    const invoice = read("billing/CreateInvoicePage.tsx");
    assert.match(invoice, /<TaxRateSelect[^>]*ariaLabel=\{`GST for line/);
    assert.match(invoice, /computeInvoiceTax\(/);
    assert.match(invoice, /taxRateId: taxOf\(item\)\?\.id \?\? null/);
    assert.doesNotMatch(invoice, /tax: totalTax/);
    assert.doesNotMatch(invoice, /setCgstPercent|setSgstPercent/);
    // A service picked from the catalogue brings its own GST.
    assert.match(invoice, /taxRateId: taxRateForMaster\(taxRates, service\)\?\.id \?\? null/);
  });
});
