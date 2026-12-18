import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const readFeatureFile = (fileName: string) =>
  fs.readFileSync(path.join(import.meta.dirname, fileName), "utf8");

test("pharmacy create form auto-selects active branch without overwriting edit branch", () => {
  const source = readFeatureFile("PharmacyFormPage.tsx");

  assert.match(source, /activeBranch/);
  assert.match(source, /const selectedBranchId = watch\("branchId"\)/);
  assert.match(
    source,
    /if \(isEditMode \|\| loading \|\| selectedBranchId \|\| !activeBranch\?\.id\)/,
  );
  assert.match(source, /branch\.id === activeBranch\.id/);
  assert.match(source, /setValue\("branchId", activeBranchCandidate\.id/);
  assert.match(source, /branchId: pharmacy\.branchId/);
});

test("pharmacy and warehouse lists use the shared table, filters, quick view, and deactivate dialogs", () => {
  for (const fileName of ["PharmaciesPage.tsx", "WarehousesPage.tsx"]) {
    const source = readFeatureFile(fileName);

    assert.match(source, /<DataTable/);
    assert.match(source, /filterPanel=\{filterPanel\}/);
    assert.match(source, /onRowClick=\{handleQuickView\}/);
    assert.match(source, /mobileCard=\{/);
    assert.match(source, /loadingText="Refreshing/);
    assert.match(source, /<Sheet/);
    assert.match(source, /Full Details/);
    assert.match(source, /handleEdit/);
    assert.match(source, /<Dialog/);
    assert.match(source, /Deactivate/);
    assert.match(source, /setIsQuickViewOpen\(false\);\s*navigateTo/s);
  }
});

test("pharmacy and warehouse detail pages follow the medicine and supplier profile layout", () => {
  for (const fileName of ["ViewPharmacyPage.tsx", "ViewWarehousePage.tsx"]) {
    const source = readFeatureFile(fileName);

    assert.match(source, /<Avatar/);
    assert.match(source, /function StatCard/);
    assert.match(source, /function Section/);
    assert.match(source, /md:grid-cols-\[280px_1fr\]/);
    assert.match(source, /Inventory Summary/);
    assert.match(source, /Record Details/);
  }
});

test("medicine list exposes selected-row transfer workflow", () => {
  const source = readFeatureFile("MedicineListPage.tsx");

  assert.match(source, /PharmacyTransferDialog/);
  assert.match(source, /enableRowSelection=\{canStock\}/);
  assert.match(source, /rowSelection=\{medicineRowSelection\}/);
  assert.match(source, /label: "Transfer"/);
  assert.match(source, /mode="warehouse-to-pharmacy"/);
});

test("pharmacy detail page exposes stock tab transfer workflow", () => {
  const source = readFeatureFile("ViewPharmacyPage.tsx");

  assert.match(source, /<Tabs/);
  assert.match(source, /<TabsTrigger value="stock"/);
  assert.match(source, /Pharmacy Stock/);
  assert.match(source, /listStockTransactions\(\{\s*pharmacyId,/s);
  assert.match(source, /createStockMovementColumns\(\{ canSelect: canStock \}\)/);
  assert.match(source, /mode="pharmacy-to-pharmacy"/);
  assert.match(source, /sourcePharmacyId=\{pharmacy\.id\}/);
});

test("stock management no longer renders direct transfer controls or location balances", () => {
  const source = readFeatureFile("StockManagementPage.tsx");

  assert.doesNotMatch(source, /Stock Transfer/);
  assert.doesNotMatch(source, /transferStockToPharmacy/);
  assert.doesNotMatch(source, /sourceWarehouseId/);
  assert.doesNotMatch(source, /destinationPharmacyId/);
  assert.doesNotMatch(source, /Location Stock Balances/);
  assert.doesNotMatch(source, /listStockBalances/);
});

test("stock management filters movements by pharmacy and defaults to warehouses", () => {
  const source = readFeatureFile("StockManagementPage.tsx");

  assert.match(source, /selectedPharmacyId/);
  assert.match(source, /pharmacyService\.getPosSettings\(\)/);
  assert.match(source, /settingsResponse\.enableMultiplePharmacies/);
  assert.match(source, /listPharmacyOptions/);
  // Godown stock is a filter only when warehouse management runs godowns.
  assert.match(source, /isMultiPharmacy && supplyMode === "godown"/);
  assert.match(source, /supplyMode === "godown" \? "Godowns" : "All pharmacies"/);
  assert.match(source, /createStockMovementColumns\(\)/);
});

test("single-pharmacy stock management skips pharmacy location calls", () => {
  const source = readFeatureFile("StockManagementPage.tsx");

  assert.match(source, /isMultiPharmacy\s*\?\s*pharmacyService\.listPharmacyOptions\(\)\s*:\s*Promise\.resolve\(\[\]\)/s);
  assert.match(source, /isMultiPharmacyMode \?/);
  assert.match(source, /isMultiPharmacyMode && supplyMode === "godown"/);
});

test("pharmacy dashboard keeps stock management linked for single pharmacy", () => {
  const source = readFeatureFile("PharmacyDashboardPage.tsx");

  assert.match(source, /path: "\/pharmacy\/stock"/);
  assert.match(source, /navigateTo\("\/pharmacy\/stock"\)/);
  assert.doesNotMatch(source, /enableMultiplePharmacies === false/);
});

test("pharmacy and warehouse forms keep required validation and supplier-style form structure", () => {
  const pharmacyForm = readFeatureFile("PharmacyFormPage.tsx");
  const warehouseForm = readFeatureFile("WarehouseFormPage.tsx");
  const pharmacyValidation = readFeatureFile("pharmacy-location.validation.ts");
  const warehouseValidation = readFeatureFile(
    "pharmacy-warehouse.validation.ts",
  );

  for (const source of [pharmacyForm, warehouseForm]) {
    assert.match(source, /md:grid-cols-\[280px_1fr\]/);
    assert.match(source, /text-xs font-medium text-gray-900 dark:text-white/);
    assert.match(source, /className="resize-none"/);
    assert.match(source, /map.*ServerError/s);
  }

  assert.match(
    pharmacyValidation,
    /branchId: z\.string\(\)\.uuid\("Select a clinic or branch"\)/,
  );
  // A godown is optional: the form asks how the pharmacy is stocked, and
  // only a supplied pharmacy must name its godown or hub.
  assert.match(
    pharmacyValidation,
    /stockMode: z\.enum\(\["independent", "hub", "fed"\]\)/,
  );
  assert.match(
    pharmacyValidation,
    /Select the godown or hub pharmacy that supplies it/,
  );
  assert.match(
    warehouseValidation,
    /name: z\.string\(\)\.trim\(\)\.min\(2, "Warehouse name is required"\)/,
  );
});
