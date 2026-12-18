import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("pharmacy service exposes POS API methods", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /async listPosHeldBills\(/);
  assert.match(source, /async createPosHeldBill\(/);
  assert.match(source, /async resumePosHeldBill\(/);
  assert.match(source, /async listPosSales\(/);
  assert.match(source, /async createPosCheckout\(/);
  assert.match(source, /async adjustPosSale\(/);
});

test("pharmacy service maps POS endpoints from config", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /ApiEndpoints\.Pharmacy\.PosHeldBills/);
  assert.match(source, /ApiEndpoints\.Pharmacy\.PosHeldBillResume/);
  assert.match(source, /ApiEndpoints\.Pharmacy\.PosSales/);
  assert.match(source, /ApiEndpoints\.Pharmacy\.PosCheckout/);
  assert.match(source, /ApiEndpoints\.Pharmacy\.PosSaleAdjust/);
});

test("pharmacy service maps POS partial payment fields", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /paidAmount\?: number/);
  assert.match(source, /paymentStatus: "Paid" \| "Partial" \| "Pending"/);
  assert.match(
    source,
    /paidAmount: Number\(item\.paidAmount \?\? item\.totalAmount \?\? 0\)/,
  );
  assert.match(source, /dueAmount: Number\(item\.dueAmount \?\? 0\)/);
  assert.match(
    source,
    /paidAmount: Number\(item\.paidAmount \?\? totalAmount\)/,
  );
});

test("pharmacy service maps POS walk-in customer mobile", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /customerMobile\?: string/);
  assert.match(source, /customerMobile: string \| null/);
  assert.match(source, /customerMobile: item\.customerMobile \?\? null/);
});

test("pharmacy service returns POS sales in latest-first order", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /const comparePosSalesLifo = /);
  assert.match(source, /new Date\(right\.createdAt\)\.getTime\(\)/);
  assert.match(source, /new Date\(left\.createdAt\)\.getTime\(\)/);
  assert.match(
    source,
    /response\.map\(mapPosSale\)\.sort\(comparePosSalesLifo\)/,
  );
});

test("pharmacy service retries POS posts when backend rejects customerMobile", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /isUnsupportedCustomerMobileError/);
  assert.match(source, /withoutCustomerMobile/);
  assert.match(source, /postPosPayloadWithCustomerMobileFallback/);
  assert.match(source, /should not exist/);
});

test("pharmacy service exposes multiple pharmacy location endpoints", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const apiPath = path.join(import.meta.dirname, "../config/api.ts");
  const serviceSource = fs.readFileSync(servicePath, "utf8");
  const apiSource = fs.readFileSync(apiPath, "utf8");

  assert.match(serviceSource, /async listPharmacies\(/);
  assert.match(serviceSource, /async listPharmacyOptions\(/);
  assert.match(serviceSource, /async createPharmacy\(/);
  assert.match(serviceSource, /async updatePharmacy\(/);
  assert.match(serviceSource, /async deletePharmacy\(/);
  assert.match(serviceSource, /async transferStockToPharmacy\(/);
  assert.match(apiSource, /Pharmacies: "\/pharmacy\/pharmacies"/);
  assert.match(apiSource, /PharmacyOptions: "\/pharmacy\/pharmacies\/options"/);
  assert.match(
    apiSource,
    /PharmacyTransfers: "\/pharmacy\/pharmacies\/transfers"/,
  );
});

test("pharmacy service exposes pharmacy warehouse endpoints", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const apiPath = path.join(import.meta.dirname, "../config/api.ts");
  const serviceSource = fs.readFileSync(servicePath, "utf8");
  const apiSource = fs.readFileSync(apiPath, "utf8");

  assert.match(serviceSource, /async listWarehouses\(/);
  assert.match(serviceSource, /async listWarehouseOptions\(/);
  assert.match(serviceSource, /async createWarehouse\(/);
  assert.match(serviceSource, /async updateWarehouse\(/);
  assert.match(serviceSource, /async deleteWarehouse\(/);
  assert.match(apiSource, /Warehouses: "\/pharmacy\/warehouses"/);
  assert.match(
    apiSource,
    /WarehouseOptions: "\/pharmacy\/warehouses\/options"/,
  );
  assert.match(
    apiSource,
    /WarehouseById: \(id: string\) => `\/pharmacy\/warehouses\/\$\{id\}`/,
  );
});

test("pharmacy service exposes live export methods and relative endpoints", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const apiPath = path.join(import.meta.dirname, "../config/api.ts");
  const serviceSource = fs.readFileSync(servicePath, "utf8");
  const apiSource = fs.readFileSync(apiPath, "utf8");

  assert.match(serviceSource, /async exportStockTransactions\(/);
  assert.match(serviceSource, /async exportPurchaseOrders\(/);
  assert.match(
    serviceSource,
    /ApiEndpoints\.Pharmacy\.StockTransactionsExport/,
  );
  assert.match(serviceSource, /ApiEndpoints\.Pharmacy\.PurchaseOrdersExport/);
  assert.match(
    apiSource,
    /StockTransactionsExport: "\/pharmacy\/stock-transactions\/export"/,
  );
  assert.match(
    apiSource,
    /PurchaseOrdersExport: "\/pharmacy\/purchase-orders\/export"/,
  );
});

test("pharmacy service maps medicine packaging fields", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(
    source,
    /purchaseUnitLabel: item\.purchaseUnitLabel \?\? "unit"/,
  );
  assert.match(source, /salesUnitLabel: item\.salesUnitLabel \?\? "unit"/);
  assert.match(
    source,
    /unitsPerPurchaseUnit: Number\(item\.unitsPerPurchaseUnit \?\? 1\)/,
  );
});

test("pharmacy export buttons use live services instead of toast-only success", () => {
  const stockPage = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/features/pharmacy/StockManagementPage.tsx",
    ),
    "utf8",
  );
  const purchaseOrdersPage = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "../components/tenant/features/pharmacy/PurchaseOrdersPage.tsx",
    ),
    "utf8",
  );

  assert.match(stockPage, /pharmacyService\.exportStockTransactions/);
  assert.doesNotMatch(stockPage, /Stock report exported!/);
  assert.match(purchaseOrdersPage, /pharmacyService\.exportPurchaseOrders/);
  assert.doesNotMatch(purchaseOrdersPage, /POs exported!/);
});

test("stock balances request does not send pagination to non-paginated endpoint", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(
    source,
    /StockBalances\}\$\{buildQuery\(filters,\s*\{\s*defaultPagination:\s*false,\s*\}\)\}/s,
  );
});

test("stock transactions can request warehouse-only movements", () => {
  const servicePath = path.join(import.meta.dirname, "pharmacy.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /warehouseOnly\?: boolean/);
  assert.match(source, /query\.set\("filter\.pharmacyId", "\$null"\)/);
});
