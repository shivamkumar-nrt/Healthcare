import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  emptyLabOrderFormValues,
  labOrderFormSchema,
  availableLabTestsForRow,
} from "./lab-order-form.validation.ts";

describe("lab order form validation", () => {
  test("requires patient, doctor, and at least one test", () => {
    const result = labOrderFormSchema.safeParse(emptyLabOrderFormValues);

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(
        result.error.issues.some((issue) => issue.path[0] === "patientId"),
        true,
      );
      assert.equal(
        result.error.issues.some((issue) => issue.path[0] === "doctorId"),
        true,
      );
    }
  });

  test("accepts a valid lab order payload", () => {
    const result = labOrderFormSchema.safeParse({
      ...emptyLabOrderFormValues,
      patientId: "patient-1",
      doctorId: "doctor-1",
      tests: [{ testId: "TEST-001" }],
      priority: "Urgent",
    });

    assert.equal(result.success, true);
  });
});

test("Create Order without a test says why instead of doing nothing", () => {
  const page = readFileSync(
    "src/components/tenant/features/lab/CreateLabOrderPage.tsx",
    "utf8",
  );
  assert.match(page, /handleSubmit\(onSubmit, onInvalid\)/);
  assert.match(page, /Select at least one lab test to create the order/);
  assert.match(page, /errors\.tests\?\.\[index\]\?\.testId\?\.message/);
});

test("the discount cannot exceed the subtotal (16-10-2026)", () => {
  const page = readFileSync(
    "src/components/tenant/features/lab/CreateLabOrderPage.tsx",
    "utf8",
  );
  assert.match(page, /watchedDiscount > subtotal/);
  assert.match(page, /if \(Number\(values\.discount \?\? 0\) > subtotal\)/);
  assert.match(page, /"Discount cannot exceed subtotal amount"/);
});

test("Generate Report is offered only once results are verified", () => {
  const page = readFileSync(
    "src/components/tenant/features/lab/ResultEntryPage.tsx",
    "utf8",
  );
  assert.match(
    page,
    /\{rs === "Verified" \|\| rs === "Delivered" \? \([\s\S]{0,300}Generate Report/,
  );
});

test("the same test cannot be added twice to an order", () => {
  const result = labOrderFormSchema.safeParse({
    ...emptyLabOrderFormValues,
    patientId: "p1",
    doctorId: "d1",
    tests: [{ testId: "JSN-CBC" }, { testId: "JSN-CBC" }],
  });
  assert.equal(result.success, false);
  assert.equal(
    result.error?.issues.find((issue) => issue.path.join(".") === "tests.1.testId")
      ?.message,
    "This test is already added",
  );
});

test("a row is not offered a test already on another row", () => {
  const catalog = [{ id: "JSN-CBC" }, { id: "JSN-TSH" }];
  const rows = [{ testId: "JSN-CBC" }, { testId: "" }];
  assert.deepEqual(
    availableLabTestsForRow(catalog, rows, 1).map((test) => test.id),
    ["JSN-TSH"],
  );
  // The row keeps its own choice.
  assert.deepEqual(
    availableLabTestsForRow(catalog, rows, 0).map((test) => test.id),
    ["JSN-CBC", "JSN-TSH"],
  );
});

test("empty, NaN, null or undefined discount defaults safely to 0", () => {
  for (const emptyVal of ["", NaN, null, undefined]) {
    const parsed = labOrderFormSchema.safeParse({
      patientId: "patient-1",
      doctorId: "doctor-1",
      tests: [{ testId: "TEST-001" }],
      discount: emptyVal,
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.discount, 0);
    }
  }
});