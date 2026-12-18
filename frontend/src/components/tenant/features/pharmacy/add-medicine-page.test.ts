import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("medicine form presents strip purchase and loose sale pricing clearly", () => {
  const filePath = path.join(import.meta.dirname, "AddMedicinePage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /purchaseUnitLabel: "strip"/);
  assert.match(source, /salesUnitLabel: "tablet"/);
  assert.match(source, /unitsPerPurchaseUnit: "10"/);
  assert.match(
    source,
    /medicine\.purchasePrice \* unitsPerPurchaseUnit/,
  );
  assert.match(
    source,
    /medicine\.sellingPrice \* unitsPerPurchaseUnit/,
  );
  assert.match(source, /purchasePrice: loosePurchasePrice/);
  assert.match(source, /sellingPrice: looseSellingPrice/);
  assert.match(source, /hasLooseSaleConversion/);
  assert.match(source, /packagingConversionText/);
  assert.match(source, /stockStorageText/);
  assert.match(source, /POS loose rate/);
  assert.match(source, /Stock quantity and stock levels are tracked in loose sale units/);
});

test("medicine form has dosage-form specific packaging defaults", () => {
  const filePath = path.join(import.meta.dirname, "AddMedicinePage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const dosageFormPackagingPresets = /);
  assert.match(source, /Syrup: \{[\s\S]*purchaseUnitLabel: "bottle"[\s\S]*salesUnitLabel: "bottle"[\s\S]*unitsPerPurchaseUnit: "1"/);
  assert.match(source, /Injection: \{[\s\S]*purchaseUnitLabel: "vial"[\s\S]*salesUnitLabel: "vial"[\s\S]*unitsPerPurchaseUnit: "1"/);
  assert.match(source, /Drops: \{[\s\S]*packSizeLabel: "Pack Size \/ Drop Bottle"/);
  assert.match(source, /Inhaler: \{[\s\S]*packSizeLabel: "Pack Size \/ Dose Count"/);
  assert.match(source, /Cream: \{[\s\S]*purchaseUnitLabel: "tube"[\s\S]*salesUnitLabel: "tube"/);
  assert.match(source, /handleDosageFormChange/);
  assert.match(source, /shouldApplyPackagingDefault/);
});
