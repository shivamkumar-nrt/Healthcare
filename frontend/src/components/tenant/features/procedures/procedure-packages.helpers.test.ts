import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildProcedurePackagesListQuery,
  calculateProcedurePackageIndividualTotal,
  calculateProcedurePackagePricing,
  PROCEDURE_PACKAGE_GST_RATES,
  emptyProcedurePackageFormValues,
  mapProcedurePackageServerError,
  mapProcedurePackagesSortingToApi,
  procedurePackageFormSchema,
  toProcedurePackagePayload,
} from "./procedure-packages.helpers.ts";

test("buildProcedurePackagesListQuery serializes package filters", () => {
  assert.equal(
    buildProcedurePackagesListQuery(
      {
        search: "angioplasty",
        departmentId: "dept-1",
        status: "Active",
      },
      { page: 2, pageSize: 25 },
      { field: "packagePrice", direction: "DESC" },
    ),
    "?search=angioplasty&filter.departmentId=%24eq%3Adept-1&filter.isActive=%24eq%3Atrue&page=2&limit=25&sortBy=packagePrice%3ADESC",
  );
});

test("buildProcedurePackagesListQuery defaults latest packages first", () => {
  assert.equal(
    buildProcedurePackagesListQuery({}, { page: 1, pageSize: 10 }),
    "?page=1&limit=10&sortBy=createdAt%3ADESC",
  );
});

test("mapProcedurePackagesSortingToApi maps supported columns only", () => {
  assert.deepEqual(
    mapProcedurePackagesSortingToApi([{ id: "isActive", desc: true }]),
    {
      field: "isActive",
      direction: "DESC",
    },
  );
  assert.equal(
    mapProcedurePackagesSortingToApi([{ id: "procedures", desc: false }]),
    undefined,
  );
});

test("calculateProcedurePackageIndividualTotal prefers GST-inclusive procedure totals", () => {
  assert.equal(
    calculateProcedurePackageIndividualTotal([
      { baseCost: 1000, totalCost: 1180 },
      { baseCost: 500, totalCost: null },
    ]),
    1680,
  );
});

/*
 * A package is a price of its own: package price + room charges, with GST on
 * that subtotal. The services it includes are shown at their own prices,
 * struck through, and never charged.
 */
test("pricing: the worked example — Chemical Peel 1500, room 200, package 8000 at 18%", () => {
  assert.deepEqual(
    calculateProcedurePackagePricing({
      individualTotal: 1500,
      roomCharges: "200",
      packagePrice: "8000",
      gstPercent: "18",
    }),
    {
      individualTotal: 1500,
      packageSubtotal: 8200,
      gstPercent: 18,
      gstAmount: 1476,
      finalPrice: 9676,
      // Dearer than the service alone: no saving to show.
      savings: 0,
    },
  );
});

test("pricing: 0% GST charges package price + room and nothing else", () => {
  const pricing = calculateProcedurePackagePricing({
    individualTotal: 11800,
    roomCharges: 1100,
    packagePrice: 2200,
    gstPercent: 0,
  });
  assert.equal(pricing.packageSubtotal, 3300);
  assert.equal(pricing.gstAmount, 0);
  assert.equal(pricing.finalPrice, 3300, "the procedures are not added on");
  assert.equal(pricing.savings, 8500);
});

test("pricing: blank inputs count as zero", () => {
  const pricing = calculateProcedurePackagePricing({
    individualTotal: 0,
    roomCharges: "",
    packagePrice: "",
    gstPercent: "",
  });
  assert.equal(pricing.finalPrice, 0);
  assert.equal(pricing.gstAmount, 0);
  assert.equal(pricing.savings, 0);
});

test("pricing: GST rounds to paise as CGST + SGST halves, like the backend", () => {
  const pricing = calculateProcedurePackagePricing({
    individualTotal: 0,
    roomCharges: "0.33",
    packagePrice: "999.99",
    gstPercent: "18",
  });
  // 1000.32 x 18% = 180.0576 -> 90.03 + 90.03.
  assert.equal(pricing.packageSubtotal, 1000.32);
  assert.equal(pricing.gstAmount, 180.06);
  assert.equal(pricing.finalPrice, 1180.38);
});

test("pricing: savings are measured against the GST-inclusive final price", () => {
  const pricing = calculateProcedurePackagePricing({
    individualTotal: 3540,
    roomCharges: 200,
    packagePrice: 2000,
    gstPercent: 18,
  });
  assert.equal(pricing.finalPrice, 2596);
  assert.equal(pricing.savings, 944);
});

test("the individual total sums GST-inclusive procedure prices", () => {
  const procedures = [
    { baseCost: 1000, totalCost: 1180 },
    { baseCost: 500, totalCost: null },
  ];
  assert.equal(calculateProcedurePackageIndividualTotal(procedures), 1680);
});

test("the GST select offers no GST and the rates services bill at", () => {
  assert.deepEqual([...PROCEDURE_PACKAGE_GST_RATES], [0, 5, 12, 18]);
});

test("the package form validates GST and sends it", () => {
  const values = {
    ...emptyProcedurePackageFormValues,
    name: "Peel Package",
    code: "pkg-2",
    departmentId: "01a10a32-438e-712f-a999-eb175e1e94f9",
    branchId: "01a10a32-4376-724f-b186-a99fe2bfe11a",
    selectedProcIds: ["01a10a32-438e-712f-a999-eb175e1e94f9"],
    packagePrice: "8000",
    roomCharges: "200",
  };

  assert.equal(emptyProcedurePackageFormValues.gstPercent, "0");
  assert.equal(
    procedurePackageFormSchema.safeParse({ ...values, gstPercent: "18" }).success,
    true,
  );
  for (const bad of ["-1", "101", "abc"]) {
    const parsed = procedurePackageFormSchema.safeParse({
      ...values,
      gstPercent: bad,
    });
    assert.equal(parsed.success, false, `${bad} is refused`);
    assert.deepEqual(
      parsed.success ? [] : parsed.error.issues.map((issue) => issue.path[0]),
      ["gstPercent"],
    );
  }
  assert.equal(
    toProcedurePackagePayload({ ...values, gstPercent: "18" }).gstPercent,
    18,
  );
  assert.equal(
    toProcedurePackagePayload({ ...values, gstPercent: "" }).gstPercent,
    0,
  );
});

test("mapProcedurePackageServerError puts GST refusals on the GST field", () => {
  const calls: Array<[string, string]> = [];
  mapProcedurePackageServerError(
    "gstPercent must not be greater than 100",
    (field, issue) => calls.push([field, issue.message]),
  );
  assert.deepEqual(calls, [
    ["gstPercent", "gstPercent must not be greater than 100"],
  ]);
});

test("buildProcedurePackagesListQuery sends the asked-for branch", () => {
  assert.equal(
    buildProcedurePackagesListQuery(
      { status: "Active", branchId: "branch-1" },
      { pageSize: 100 },
    ),
    "?branchId=branch-1&filter.isActive=%24eq%3Atrue&page=1&limit=100&sortBy=createdAt%3ADESC",
  );
});

test("the package form requires a branch and sends it", () => {
  const values = {
    ...emptyProcedurePackageFormValues,
    name: "Cataract Package",
    code: "pkg-1",
    departmentId: "01a10a32-438e-712f-a999-eb175e1e94f9",
    selectedProcIds: ["01a10a32-438e-712f-a999-eb175e1e94f9"],
    packagePrice: "1000",
  };

  const missing = procedurePackageFormSchema.safeParse(values);
  assert.equal(missing.success, false);
  assert.deepEqual(
    missing.success
      ? []
      : missing.error.issues
          .filter((issue) => issue.path[0] === "branchId")
          .map((issue) => issue.message),
    ["Branch is required"],
  );

  const withBranch = { ...values, branchId: "01a10a32-4376-724f-b186-a99fe2bfe11a" };
  assert.equal(procedurePackageFormSchema.safeParse(withBranch).success, true);
  assert.equal(toProcedurePackagePayload(withBranch).branchId, "01a10a32-4376-724f-b186-a99fe2bfe11a");
});

test("mapProcedurePackageServerError puts branch refusals on the branch field", () => {
  for (const message of ["Branch is required.", "Branch access denied"]) {
    const calls: Array<[string, string]> = [];
    mapProcedurePackageServerError(message, (field, issue) =>
      calls.push([field, issue.message]),
    );
    assert.deepEqual(calls, [["branchId", message]]);
  }
});
