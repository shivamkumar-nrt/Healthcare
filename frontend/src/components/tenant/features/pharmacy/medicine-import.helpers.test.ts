import assert from "node:assert/strict";
import test from "node:test";
import {
  hasAcceptedMedicineImportExtension,
  medicineImportSchema,
} from "./medicine-import.helpers.ts";

test("hasAcceptedMedicineImportExtension accepts csv and excel files", () => {
  assert.equal(hasAcceptedMedicineImportExtension("medicines.csv"), true);
  assert.equal(hasAcceptedMedicineImportExtension("medicines.xlsx"), true);
  assert.equal(hasAcceptedMedicineImportExtension("medicines.xls"), true);
  assert.equal(hasAcceptedMedicineImportExtension("medicines.pdf"), false);
});

test("medicineImportSchema validates file presence and extension", () => {
  const validFile = new File(["xlsx"], "medicines.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const valid = medicineImportSchema.safeParse({
    file: validFile,
  });
  assert.equal(valid.success, true);

  const invalidFile = new File(["txt"], "medicines.txt", {
    type: "text/plain",
  });
  const invalid = medicineImportSchema.safeParse({
    file: invalidFile,
  });
  assert.equal(invalid.success, false);
});
