import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  resolvePharmacyDosageForm,
  routeForDosageForm,
} from "./pharmacy-medicine-form.ts";

describe("resolvePharmacyDosageForm", () => {
  test("uses the form the pharmacy recorded, whatever the name says", () => {
    assert.equal(
      resolvePharmacyDosageForm({
        dosageForm: "Lotion",
        category: "Cosmeceutical",
        name: "Ketoconazole Tablet-free Scalp Care",
      }),
      "Lotion",
    );
    assert.equal(
      resolvePharmacyDosageForm({ dosageForm: "Shampoo", name: "Ketozole" }),
      "Shampoo",
    );
  });

  test("reads an older item whose category held the form", () => {
    assert.equal(
      resolvePharmacyDosageForm({ dosageForm: null, category: "Syrup" }),
      "Syrup",
    );
  });

  test("never takes a classification for a form", () => {
    assert.equal(
      resolvePharmacyDosageForm({
        dosageForm: "",
        category: "Allopathic Medicine",
        name: "Dolo 650",
      }),
      "",
    );
  });

  test("falls back to the name or pack, specific forms first", () => {
    assert.equal(
      resolvePharmacyDosageForm({ category: "General", name: "Anti dandruff shampoo" }),
      "Shampoo",
    );
    assert.equal(
      resolvePharmacyDosageForm({ name: "Moxi eye drops" }),
      "Eye Drops",
    );
    assert.equal(
      resolvePharmacyDosageForm({ name: "Zincovit", packSize: "15 tablets" }),
      "Tablet",
    );
  });

  test("leaves the form empty rather than guessing Tablet", () => {
    assert.equal(resolvePharmacyDosageForm({ name: "Azithral" }), "");
  });
});

describe("routeForDosageForm", () => {
  test("routes the pharmacy's forms", () => {
    assert.equal(routeForDosageForm("Tablet"), "Oral");
    assert.equal(routeForDosageForm("Syrup"), "Oral");
    assert.equal(routeForDosageForm("Lotion"), "Topical");
    assert.equal(routeForDosageForm("Shampoo"), "Topical");
    assert.equal(routeForDosageForm("Eye Drops"), "Ophthalmic");
    assert.equal(routeForDosageForm("Ear Drops"), "Otic");
    assert.equal(routeForDosageForm("Nasal Spray"), "Nasal");
    assert.equal(routeForDosageForm("Injection"), "IV");
    assert.equal(routeForDosageForm("Inhaler"), "Inhalation");
    assert.equal(routeForDosageForm(""), "Oral");
  });
});
