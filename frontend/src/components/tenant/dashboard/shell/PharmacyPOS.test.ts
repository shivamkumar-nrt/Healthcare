import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("PharmacyPOS uses remote patient search and POS service calls", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /appointmentsService\.getAppointmentPatients/);
  assert.match(source, /pharmacyService\.createPosHeldBill/);
  assert.match(source, /pharmacyService\.resumePosHeldBill/);
  assert.match(source, /pharmacyService\.createPosCheckout/);
  assert.match(source, /pharmacyService\.adjustPosSale/);
  assert.match(source, /pharmacyService\.getPosSale/);
});

test("PharmacyPOS does not keep hardcoded header KPI values", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.doesNotMatch(source, /const todaySales = 18450;/);
  assert.doesNotMatch(source, /const todayRxCount = 34;/);
  assert.doesNotMatch(source, /const todayBillCount = 47;/);
  assert.match(source, /const todayBillCount = useMemo\(/);
  assert.match(source, /const todayRxCount = useMemo\(/);
  assert.match(source, /const todaySales = useMemo\(/);
});

test("PharmacyPOS uses readable patient numbers and exposes post-sale print", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /patientNumber: rx\.patientNumber \|\| rx\.patientId/);
  assert.match(
    source,
    /patientNumber: bill\.patientNumber \?\? bill\.patientId/,
  );
  assert.match(source, /setLastCompletedSaleId\(sale\.id\)/);
  assert.match(source, /handleReprint\(lastCompletedSaleId\)/);
});

test("PharmacyPOS sends paid amount and keeps partial payment UI minimal", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /paidAmount: Number\(paidAmountInput \|\| "0"\)/);
  // The default follows what is still payable after the advance, not the
  // gross: prefilling the full total would have the counter collect money the
  // patient had already handed over.
  assert.match(
    source,
    /payableAfterWallet > 0 \? payableAfterWallet\.toFixed\(2\) : ""/,
  );
  assert.match(source, /Due \{formatCurrency\(dueAmount\)\}/);
  assert.match(source, /sale\.paymentStatus !== "Paid"/);
  assert.doesNotMatch(source, /PartialPaymentModal/);
  assert.doesNotMatch(source, /partial payment step/i);
});

test("PharmacyPOS captures walk-in customer name and mobile", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /walkInCustomerName/);
  assert.match(source, /walkInCustomerMobile/);
  assert.match(source, /aria-label="Walk-in customer name"/);
  assert.match(source, /aria-label="Walk-in mobile number"/);
  assert.match(
    source,
    /customerName:[\s\S]*walkInCustomerName\.trim\(\) \|\| "Walk-in"/,
  );
  assert.match(
    source,
    /customerMobile:[\s\S]*walkInCustomerMobile\.trim\(\) \|\| undefined/,
  );
});

test("PharmacyPOS sorts recent sales by latest date-time and shows customer type", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /customerType: item\.customerType/);
  assert.match(source, /createdAt: item\.createdAt/);
  assert.match(source, /const sortedRecentSales = useMemo/);
  assert.match(source, /new Date\(right\.createdAt\)\.getTime\(\)/);
  assert.match(source, /new Date\(left\.createdAt\)\.getTime\(\)/);
  assert.match(source, /formatCustomerTypeLabel\(sale\.customerType\)/);
});

test("PharmacyPOS displays POS quantities using medicine sales units", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const formatSaleUnitQty = /);
  assert.match(source, /formatSaleUnitQty\(item\.medicine, item\.qty\)/);
  assert.match(source, /Sale Qty/);
  assert.match(source, /Unit Price/);
  assert.match(source, /formatSaleUnitQty\(med, inCart\.qty\)/);
  assert.match(source, /formatSaleUnitStock\(med\)/);
  assert.match(source, /formatSaleUnitPriceLabel\(med\)/);
  assert.match(source, /const updateCartUnitQty = useCallback/);
  assert.match(source, /const setCartUnitMode = useCallback/);
  assert.match(source, /type CartUnitMode = "strip" \| "loose"/);
  assert.match(
    source,
    /const getUnitsPerPurchaseUnit = \(medicine: Medicine\)/,
  );
  assert.match(source, /const canUseStripMode = \(medicine: Medicine\)/);
  assert.match(source, /getCartLineQtyInputValue\(item\)/);
  assert.match(source, /Strip/);
  assert.match(source, /Loose/);
  assert.match(source, /onModeChange={setCartUnitMode}/);
  assert.doesNotMatch(source, /type="checkbox"/);
  assert.match(source, /item\.qty,/);
  assert.doesNotMatch(source, /x\{item\.qty\}/);
  assert.doesNotMatch(source, /\{inCart\.qty\}/);
  // The counter must print a real unit label ("3 tablets"), never the generic
  // "3 ea". Anchored on a word boundary because the bare / ea/ also matched
  // the word "each" in the file's own comments, which failed the test for
  // reasons that had nothing to do with what it is guarding.
  assert.doesNotMatch(source, / ea\b/);
  assert.doesNotMatch(source, /Stk:/);
});

/**
 * §7.4: the advance settles the bill before any tender is counted.
 *
 * Those rupees reached the clinic on the day they were topped up. Counting
 * them again in today's drawer would overstate the day's collection by exactly
 * the redeemed amount, which is why the tender works off the remainder.
 */
test("PharmacyPOS spends the advance before it opens the drawer", () => {
  const filePath = path.join(import.meta.dirname, "PharmacyPOS.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /walletAmount:/);
  assert.match(source, /payableAfterWallet/);
  // The balance is read fresh per patient, never carried over from the last
  // one served.
  assert.match(source, /getWalletStatement\(patientId\)/);
  // Offered only where an advance can exist.
  assert.match(source, /customerType === "patient" && \(walletBalance \?\? 0\) > 0/);
});
