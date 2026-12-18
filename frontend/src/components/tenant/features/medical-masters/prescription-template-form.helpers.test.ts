import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  emptyTemplateRow,
  itemsErrorMessage,
  prescriptionTemplateMasterSchema,
  toTemplateFormValues,
  toTemplateInput,
  type PrescriptionTemplateMasterFormValues,
} from "./prescription-template-form.helpers";

const valid: PrescriptionTemplateMasterFormValues = {
  name: "  Acne – mild ",
  doctorId: "",
  status: "Active",
  diagnoses: [{ code: "L70.0", description: "Acne vulgaris" }],
  items: [
    emptyTemplateRow({
      medication: " Doxy 100 ",
      medicineId: "med-1",
      dosage: "1 tablet",
      frequency: "1-0-1",
      timing: "After meal",
      duration: "",
    }),
    emptyTemplateRow({ medication: "   " }),
  ],
  generalInstructions: "  Avoid sun ",
};

describe("prescription template form", () => {
  test("accepts a named template with a medicine", () => {
    assert.equal(prescriptionTemplateMasterSchema.safeParse(valid).success, true);
  });

  test("needs a name", () => {
    const result = prescriptionTemplateMasterSchema.safeParse({
      ...valid,
      name: "   ",
    });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0].path, ["name"]);
  });

  test("needs at least one medicine with a name", () => {
    const result = prescriptionTemplateMasterSchema.safeParse({
      ...valid,
      items: [emptyTemplateRow({ medication: " " })],
    });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0].path, ["items"]);
    assert.equal(result.error?.issues[0].message, "Add at least one medicine");
  });

  test("becomes the API body: trimmed, blank rows and fields dropped, empty doctor = all doctors", () => {
    assert.deepEqual(toTemplateInput(valid), {
      name: "Acne – mild",
      doctorId: null,
      isActive: true,
      diagnoses: [{ code: "L70.0", description: "Acne vulgaris" }],
      items: [
        {
          medication: "Doxy 100",
          medicineId: "med-1",
          dosage: "1 tablet",
          frequency: "1-0-1",
          timing: "After meal",
        },
      ],
      generalInstructions: "Avoid sun",
    });
    assert.equal(
      toTemplateInput({ ...valid, doctorId: "doc-1", status: "Inactive" })
        .doctorId,
      "doc-1",
    );
    assert.equal(
      toTemplateInput({ ...valid, generalInstructions: " " })
        .generalInstructions,
      null,
    );
  });

  test("a new template starts for the given doctor; an existing one loads its rows", () => {
    const fresh = toTemplateFormValues(null, "doc-1");
    assert.equal(fresh.doctorId, "doc-1");
    assert.equal(fresh.status, "Active");
    assert.deepEqual(fresh.items, []);

    const loaded = toTemplateFormValues(
      {
        id: "t-1",
        name: "Acne",
        doctorId: null,
        doctorName: null,
        isActive: false,
        diagnoses: [],
        items: [{ medication: "Doxy 100", dosage: null, frequency: "1-0-1" }],
        generalInstructions: null,
        lastUsedAt: null,
        createdAt: "",
        updatedAt: "",
      },
      "doc-1",
    );
    assert.equal(loaded.doctorId, "");
    assert.equal(loaded.status, "Inactive");
    assert.equal(loaded.items.length, 1);
    assert.equal(loaded.items[0].medication, "Doxy 100");
    assert.equal(loaded.items[0].dosage, "");
    assert.equal(loaded.items[0].frequency, "1-0-1");
    assert.ok(loaded.items[0].id);
    assert.equal(loaded.generalInstructions, "");
  });

  test("rows get distinct ids", () => {
    assert.notEqual(emptyTemplateRow({}).id, emptyTemplateRow({}).id);
  });
});

describe("medicine row errors", () => {
  test("a row's own error is surfaced, not only the list's", () => {
    // RHF puts a row field's error at items[i].field, which the list-level
    // message never shows: Create would do nothing and say nothing.
    assert.equal(
      itemsErrorMessage([undefined, { medication: { message: "Medicine name is too long" } }]),
      "Medicine name is too long",
    );
    assert.equal(
      itemsErrorMessage({ message: "Add at least one medicine" }),
      "Add at least one medicine",
    );
    assert.equal(
      itemsErrorMessage({ root: { message: "Up to 50 medicines" } }),
      "Up to 50 medicines",
    );
    assert.equal(itemsErrorMessage(undefined), null);
  });
});
