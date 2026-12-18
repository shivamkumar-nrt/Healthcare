import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("sales dashboard shows pharmacy sale, profit, loss, discount, tax, and cost KPIs", () => {
  const filePath = path.join(import.meta.dirname, "SalesDashboardPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /label: "Total Sale"/);
  assert.match(source, /buildDetailedDashboard/);
  assert.match(source, /pharmacyService\.listPosSales/);
  assert.match(source, /pharmacyService\.listMedicines/);
  assert.match(source, /getLooseUnitCost/);
  assert.match(
    source,
    /totalSaleAmount: Number\(raw\?\.totalSaleAmount \?\? netSales\)/,
  );
  assert.match(source, /totalDiscountGiven = saleRows\.reduce/);
  assert.match(source, /totalTaxPaid = saleRows\.reduce/);
  assert.match(source, /costOfGoodsSold = saleRows\.reduce/);
  assert.match(source, /value: kpis\.totalSaleAmount/);
  assert.match(source, /label: "Profit"/);
  assert.match(source, /value: kpis\.profitAmount/);
  assert.match(source, /label: "Loss"/);
  assert.match(source, /value: kpis\.lossAmount/);
  assert.match(source, /label: "Discount"/);
  assert.match(source, /value: kpis\.totalDiscountGiven/);
  assert.match(source, /label: "Tax Paid"/);
  assert.match(source, /value: kpis\.totalTaxPaid/);
  assert.match(source, /label: "Cost"/);
  assert.match(source, /value: kpis\.costOfGoodsSold/);
  assert.match(source, /Revenue \{formatINR\(item\.amount\)\}/);
  assert.match(source, /Cost \{formatINR\(item\.costAmount \?\? 0\)\}/);
  assert.match(source, /Net Profit\/Loss/);
});
