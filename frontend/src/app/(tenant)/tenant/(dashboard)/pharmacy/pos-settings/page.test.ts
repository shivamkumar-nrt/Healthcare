import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("pharmacy POS settings route uses the themed page component", () => {
  const filePath = path.join(import.meta.dirname, "page.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /<PosSettingsPage \/>/);
});

test("POS settings form does not require a godown for multiple pharmacies", () => {
  const componentPath = path.join(
    import.meta.dirname,
    "../../../../../../components/tenant/features/pharmacy/PosSettingsPage.tsx",
  );
  const source = fs.readFileSync(componentPath, "utf8");

  // A godown is optional: the server picks or creates where stock goes and
  // asks for a default only when the clinic already has a godown or pharmacy.
  assert.doesNotMatch(
    source,
    /Default warehouse is required when multiple pharmacies are enabled/,
  );
  assert.match(source, /name="defaultPharmacyId"/);
  assert.match(source, /defaultPharmacyId: defaultPharmacyId \|\| null/);
  // Warehouse management: a switch, Godown / Hub, and the hub.
  assert.match(source, /name="warehouseManagementEnabled"/);
  assert.match(source, /name="warehouseMode"/);
  assert.match(source, /name="hubPharmacyId"/);
  assert.match(source, /option\.receivesFromSupplier/);
});
