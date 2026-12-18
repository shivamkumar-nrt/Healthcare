import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  emptyLabTestFormValues,
  labTestRequiredFieldLabels,
  labTestFormSchema,
} from "./test-form.validation.ts";

describe("lab test form validation", () => {
  // GST on every patient bill (04-11-2026): a test is exempt until the
  // clinic picks its GST.
  test("starts exempt and keeps the GST picked", () => {
    assert.equal(emptyLabTestFormValues.taxRateId, null);
    const result = labTestFormSchema.safeParse({
      ...emptyLabTestFormValues,
      name: "Vitamin D",
      shortName: "VITD",
      category: "Biochemistry",
      department: "Biochemistry",
      sampleType: "Blood",
      sampleVolume: "3 mL",
      containerType: "SST",
      parameters: [
        { name: "25-OH Vitamin D", unit: "ng/mL", refRangeMale: "30-100", refRangeFemale: "30-100" },
      ],
      taxRateId: "tax-18",
    });
    assert.equal(result.success && result.data.taxRateId, "tax-18");
  });

  test("rejects blank required fields", () => {
    const result = labTestFormSchema.safeParse(emptyLabTestFormValues);

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(
        result.error.issues.some((issue) => issue.path[0] === "name"),
        true,
      );
    }
  });

  test("accepts a valid lab test payload", () => {
    const result = labTestFormSchema.safeParse({
      ...emptyLabTestFormValues,
      name: "Complete Blood Count",
      shortName: "CBC",
      category: "Hematology",
      department: "Hematology",
      sampleType: "Blood",
      sampleVolume: "3 mL",
      containerType: "EDTA Tube",
      price: 450,
      cost: 120,
      tatHours: 4,
      parameters: [
        {
          name: "Hemoglobin",
          unit: "g/dL",
          refRangeMale: "13-17",
          refRangeFemale: "12-15",
        },
      ],
    });

    assert.equal(result.success, true);
  });

  test("lists user-visible labels for required catalog fields", () => {
    assert.deepEqual([...labTestRequiredFieldLabels], [
      "Test Name",
      "Test Code",
      "Category",
      "Department",
      "Sample Type",
      "Sample Volume",
      "Container Type",
    ]);
  });
});
