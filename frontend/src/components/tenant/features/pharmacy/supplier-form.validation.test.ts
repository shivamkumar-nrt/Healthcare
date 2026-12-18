import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  supplierFormSchema,
  type SupplierFormValues,
} from "./supplier-form.validation.ts";

const validSupplier: SupplierFormValues = {
  name: "Lokesh Pharma",
  contactPerson: "Lokesh Gupta",
  phone: "7894566545",
  email: "lokesh@example.com",
  address: "",
  gstin: "",
  drugLicense: "",
  paymentTerms: "Net 30",
  status: "Active",
};

test("supplier form schema rejects invalid email formats", () => {
  const result = supplierFormSchema.safeParse({
    ...validSupplier,
    email: "lokesh",
  });

  assert.equal(result.success, false);
  if (result.success) {
    return;
  }

  assert.equal(
    result.error.flatten().fieldErrors.email?.[0],
    "Enter a valid email address",
  );
});

/**
 * A licence number stays perfectly readable after the licence has stopped
 * being one, which is why the expiry is a separate field — and why a form that
 * collects it but drops it on save would be worse than not collecting it at
 * all: an unchecked supplier would read as a checked one.
 */
test("supplier form carries a licence expiry, and blank is a real answer", () => {
  assert.equal(
    supplierFormSchema.safeParse({
      ...validSupplier,
      drugLicenseValidUpto: "2027-03-31",
    }).success,
    true,
  );

  // A clinic that has not been given the date must be able to record the
  // number without inventing one; a guessed expiry is worse than a blank.
  assert.equal(
    supplierFormSchema.safeParse({
      ...validSupplier,
      drugLicenseValidUpto: "",
    }).success,
    true,
  );
});

test("the licence expiry survives the round trip to the API", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "AddSupplierPage.tsx"),
    "utf8",
  );

  // Loaded back into the form, or editing a supplier silently clears it.
  assert.match(page, /drugLicenseValidUpto: response\.drugLicenseValidUpto/);
  // Sent as null rather than dropped, or clearing the box keeps the old date.
  assert.match(
    page,
    /drugLicenseValidUpto: values\.drugLicenseValidUpto\?\.trim\(\) \|\| null/,
  );
});
