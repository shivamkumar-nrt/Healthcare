import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const featureRoot = import.meta.dirname;
const srcRoot = path.resolve(featureRoot, "../../../..");

const read = (relative: string) =>
  fs.readFileSync(path.join(srcRoot, relative), "utf8");

const salesRecordsSource = read(
  "components/tenant/features/pharmacy/SalesRecordsPage.tsx",
);
const pharmacyServiceSource = read("services/pharmacy.service.ts");
const apiConfigSource = read("config/api.ts");
const settingsServiceSource = read("services/settings.service.ts");
const notificationSettingsSource = read(
  "components/tenant/features/settings/TenantNotificationSettings.tsx",
);
const backendDefaultsSource = read(
  "../../backend/src/modules/settings/notification-settings.defaults.ts",
);

/**
 * §6 asks for the bill to reach the patient. The PDF was already being built
 * and then going nowhere, so these pin the path from the sales record to the
 * provider — and the notification event that lets an admin switch it off.
 */
describe("an invoice can be sent from the sales record", () => {
  test("the row action calls the send", () => {
    assert.match(salesRecordsSource, /Send Invoice/);
    assert.match(
      salesRecordsSource,
      /handleSendInvoice\(row\.original\.id\)/,
    );
  });

  test("a send that did not happen is explained, not swallowed", () => {
    assert.match(salesRecordsSource, /describeInvoiceDispatchFailure\(result\)/);
    // Success is only claimed when a channel actually carried it.
    assert.match(salesRecordsSource, /if \(result\.sentChannel\)/);
  });

  test("the service posts to the send endpoint", () => {
    assert.match(
      apiConfigSource,
      /PosSaleInvoiceSend: \(id: string\) =>\s*`\/pharmacy\/pos\/sales\/\$\{id\}\/invoice\/send`/,
    );
    assert.match(pharmacyServiceSource, /async sendSaleInvoice\(/);
    assert.match(
      pharmacyServiceSource,
      /ApiEndpoints\.Pharmacy\.PosSaleInvoiceSend\(id\)/,
    );
  });

  test("the result type carries the per-channel reasons", () => {
    assert.match(
      pharmacyServiceSource,
      /sentChannel: PharmacyInvoiceChannel \| null;/,
    );
    assert.match(
      pharmacyServiceSource,
      /attempts: PharmacyInvoiceDispatchAttempt\[\];/,
    );
  });
});

describe("the invoice event is admin-controllable", () => {
  // An event the backend can raise but the settings screen cannot list is an
  // event nobody can switch off.
  test("front and back ends know the same event id", () => {
    assert.match(backendDefaultsSource, /'pharmacy_invoice_sent'/);
    assert.match(settingsServiceSource, /"pharmacy_invoice_sent"/);
    assert.match(notificationSettingsSource, /id: "pharmacy_invoice_sent"/);
  });

  test("WhatsApp is on by default, matching §6's primary channel", () => {
    assert.match(
      notificationSettingsSource,
      /pharmacy_invoice_sent: \{[^}]*whatsapp: true/,
    );
  });
});
