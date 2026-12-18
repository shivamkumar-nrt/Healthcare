import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/*
 * A197: the portal's data is read once, when the patient signs in. An invoice
 * the clinic sends afterwards arrived as a notification, but the Invoices page
 * did not list it and "View invoice" opened "Invoice not found" until the
 * whole page was reloaded. Both invoice pages read the data again.
 */
const read = (file: string) =>
  fs.readFileSync(path.join(import.meta.dirname, file), "utf8");

test("the invoices list reads the patient's invoices again when it opens", () => {
  const source = read("PatientInvoicesPage.tsx");

  assert.match(source, /const \{ portalData, loading, refresh \} = usePatientPortalData\(\)/);
  assert.match(source, /useEffect\(\(\) => \{\s*if \(!loading\) \{\s*void refresh\(\);/);
});

test("an invoice missing from the loaded data is looked for again before 'not found'", () => {
  const source = read("PatientInvoiceDetailPage.tsx");

  assert.match(source, /const \{ portalData, loading, refresh \} = usePatientPortalData\(\)/);
  assert.match(source, /setRefreshedFor\(invoiceRouteId\);\s*void refresh\(\);/);
  // While that second look is in flight the page says so, not "not found".
  assert.match(source, /stillLooking/);
  assert.match(source, /Loading invoice/);
  const notFound = source.indexOf("Invoice not found");
  const looking = source.indexOf("if (stillLooking)");
  assert.ok(looking > -1 && looking < notFound);
});
