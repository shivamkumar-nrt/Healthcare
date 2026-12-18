import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  offeredTaxRates,
  splitGst,
  taxDraftError,
  taxRateLabel,
  taxRateForMaster,
  taxTermsOf,
  type TaxRateOption,
} from "./tax-rates.helpers.ts";

/*
 * GST & Taxes (04-11-2026): every place that charges GST picks a tax from
 * General Settings, and the tax decides the rate.
 */
const RATES: TaxRateOption[] = [
  { id: "ex", name: "Exempt", ratePercent: 0, isExempt: true, isActive: true },
  { id: "g0", name: "GST 0%", ratePercent: 0, isExempt: false, isActive: true },
  { id: "g5", name: "GST 5%", ratePercent: 5, isExempt: false, isActive: true },
  { id: "g18", name: "GST 18%", ratePercent: 18, isExempt: false, isActive: true },
  { id: "old", name: "GST 28%", ratePercent: 28, isExempt: false, isActive: false },
];

describe("tax terms", () => {
  test("a tax gives the master its rate and treatment", () => {
    assert.deepEqual(taxTermsOf(RATES[3]), {
      taxRateId: "g18",
      gstPercent: "18",
      taxTreatment: "taxable",
    });
    assert.deepEqual(taxTermsOf(RATES[0]), {
      taxRateId: "ex",
      gstPercent: "0",
      taxTreatment: "exempt",
    });
  });

  test("labels a tax with its rate, and says so when it is exempt or inactive", () => {
    assert.equal(taxRateLabel(RATES[3]), "GST 18% (18%)");
    assert.equal(taxRateLabel(RATES[0]), "Exempt");
    assert.equal(taxRateLabel(RATES[4]), "GST 28% (28%) — inactive");
  });
});

describe("the tax a master shows", () => {
  test("is the tax it is linked to", () => {
    assert.equal(
      taxRateForMaster(RATES, { taxRateId: "g5", gstPercent: "18" })?.id,
      "g5",
    );
  });

  test("is matched by rate for a master saved before the tax master", () => {
    assert.equal(
      taxRateForMaster(RATES, { taxRateId: null, gstPercent: "18.00" })?.id,
      "g18",
    );
    assert.equal(
      taxRateForMaster(RATES, {
        taxRateId: null,
        gstPercent: "0",
        taxTreatment: "exempt",
      })?.id,
      "ex",
    );
    assert.equal(
      taxRateForMaster(RATES, { taxRateId: null, gstPercent: "0" })?.id,
      "g0",
    );
  });

  test("is none when nothing matches", () => {
    assert.equal(
      taxRateForMaster(RATES, { taxRateId: null, gstPercent: "7" }),
      null,
    );
  });
});

describe("splitting GST on a bill", () => {
  test("halves the rate into CGST and SGST", () => {
    assert.deepEqual(splitGst(18), { cgst: 9, sgst: 9 });
    assert.deepEqual(splitGst(5), { cgst: 2.5, sgst: 2.5 });
    assert.deepEqual(splitGst(0), { cgst: 0, sgst: 0 });
  });
});

describe("the taxes a dropdown offers", () => {
  test("are the active ones", () => {
    assert.deepEqual(
      offeredTaxRates(RATES, null).map((rate) => rate.id),
      ["ex", "g0", "g5", "g18"],
    );
  });

  test("keep an inactive tax the record already uses, so it still shows", () => {
    assert.deepEqual(
      offeredTaxRates(RATES, "old").map((rate) => rate.id),
      ["ex", "g0", "g5", "g18", "old"],
    );
  });
});

describe("adding or editing a tax in General Settings", () => {
  test("needs a name", () => {
    assert.equal(
      taxDraftError({ name: "  ", ratePercent: "18", isExempt: false }),
      "Give the tax a name.",
    );
  });

  test("needs a rate from 0 to 100 unless it is exempt", () => {
    for (const ratePercent of ["", "-1", "101", "abc"]) {
      assert.equal(
        taxDraftError({ name: "GST", ratePercent, isExempt: false }),
        "Enter a rate between 0 and 100.",
        ratePercent,
      );
    }
    assert.equal(
      taxDraftError({ name: "GST 0%", ratePercent: "0", isExempt: false }),
      null,
    );
    assert.equal(
      taxDraftError({ name: "Exempt", ratePercent: "", isExempt: true }),
      null,
    );
  });
});
