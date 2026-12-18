import assert from "node:assert/strict";
import test from "node:test";
import type { ChargeLine } from "../../../../services/ipd-billing.service.ts";
import type { IpdPackage, PackageDeviation } from "../../../../services/ipd-packages.service.ts";
import { groupCharges } from "./billing.helpers.ts";
import {
  describeCover,
  describeWindow,
  deviationRows,
  emptyPackageForm,
  packageFormPayload,
  packageFormProblem,
  packageToForm,
  pickablePackages,
} from "./packages.helpers.ts";

const pkg = (overrides: Partial<IpdPackage> = {}): IpdPackage => ({
  id: "p1",
  code: "LSCS",
  name: "Caesarean section",
  description: null,
  price: 45000,
  gstPercent: 0,
  total: 45000,
  includedDays: 3,
  includedChargeTypes: ["Bed", "DoctorVisit", "Nursing"],
  branchId: null,
  branchName: null,
  isActive: true,
  timesUsed: 0,
  ...overrides,
});

const deviation = (overrides: Partial<PackageDeviation> = {}): PackageDeviation => ({
  packageTotal: 45000,
  coveredTotal: 40000,
  variance: -5000,
  overrun: false,
  excludedTotal: 0,
  beyondDaysTotal: 0,
  extraBedDays: 0,
  billableTotal: 45000,
  ...overrides,
});

test("the cover reads in bill order with the days", () => {
  assert.equal(describeCover(pkg()), "Bed, Doctor visits and Nursing for 3 days");
  assert.equal(describeCover(pkg({ includedChargeTypes: ["Lab", "Bed"], includedDays: 1 })), "Bed and Lab for 1 day");
  assert.equal(describeCover(pkg({ includedChargeTypes: ["Pharmacy"], includedDays: null })), "Medicines and supplies for the whole stay");
});

test("the covered window reads as dates, or the whole stay", () => {
  assert.equal(describeWindow({ firstDay: "2026-12-10", lastDay: "2026-12-12" }), "Covers 10 Dec to 12 Dec");
  assert.equal(describeWindow({ firstDay: "2026-12-10", lastDay: null }), "Covers from 10 Dec, the whole stay");
});

test("a package within its price shows the margin", () => {
  const rows = deviationRows(deviation());
  assert.deepEqual(rows.map((r) => r.label), [
    "Package price (with GST)",
    "Covered work at list rates",
    "Within the package by",
    "Patient pays in all",
  ]);
  assert.equal(rows[2].value, "₹5,000");
  assert.equal(rows[2].tone, "good");
});

test("an overrun, extras and extra days are all spelled out", () => {
  const rows = deviationRows(
    deviation({ coveredTotal: 52000, variance: 7000, overrun: true, excludedTotal: 1200, beyondDaysTotal: 6000, extraBedDays: 2, billableTotal: 52200 }),
  );
  const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.equal(byLabel["Overrun absorbed"].value, "₹7,000");
  assert.equal(byLabel["Overrun absorbed"].tone, "warn");
  assert.equal(byLabel["Not included, billed separately"].value, "₹1,200");
  assert.equal(byLabel["After the package days (2 extra bed days)"].value, "₹6,000");
  assert.equal(byLabel["Patient pays in all"].value, "₹52,200");
});

test("the form is checked the way the server checks it", () => {
  const ok = { ...emptyPackageForm(), code: "LSCS", name: "Caesarean", price: "45000" };
  assert.equal(packageFormProblem(ok), null);
  assert.match(packageFormProblem({ ...ok, code: "L" }) ?? "", /code/);
  assert.match(packageFormProblem({ ...ok, name: "ab" }) ?? "", /name/);
  assert.match(packageFormProblem({ ...ok, price: "0" }) ?? "", /price/);
  assert.match(packageFormProblem({ ...ok, price: "10.555" }) ?? "", /valid price/);
  assert.match(packageFormProblem({ ...ok, gst: "120" }) ?? "", /GST/);
  assert.match(packageFormProblem({ ...ok, days: "2.5" }) ?? "", /whole number/);
  assert.match(packageFormProblem({ ...ok, days: "400" }) ?? "", /365/);
  assert.match(packageFormProblem({ ...ok, types: [] }) ?? "", /at least one/);
  assert.match(packageFormProblem({ ...ok, types: ["Package"] }) ?? "", /at least one/);
});

test("the payload is trimmed, ordered and clears the days when left empty", () => {
  const payload = packageFormPayload({
    ...emptyPackageForm(),
    code: " lscs ",
    name: " Caesarean ",
    description: "  ",
    price: "45,000",
    types: ["Lab", "Bed"],
  });
  assert.deepEqual(payload, {
    code: "LSCS",
    name: "Caesarean",
    price: 45000,
    gstPercent: 0,
    includedDays: null,
    includedChargeTypes: ["Bed", "Lab"],
    isActive: true,
  });
});

test("editing keeps the id and the branch, so the package is not widened", () => {
  const form = packageToForm(pkg({ id: "p9", branchId: "b1", includedDays: null, description: "Normal" }));
  assert.equal(form.days, "");
  const payload = packageFormPayload(form);
  assert.equal(payload.id, "p9");
  assert.equal(payload.branchId, "b1");
  assert.equal(payload.description, "Normal");
});

test("only active packages can be picked, by name", () => {
  const rows = pickablePackages([
    pkg({ id: "a", name: "Knee replacement" }),
    pkg({ id: "b", name: "Appendectomy" }),
    pkg({ id: "c", name: "Angioplasty", isActive: false }),
  ]);
  assert.deepEqual(rows.map((r) => r.id), ["b", "a"]);
});

test("package lines head the bill and the cover closes it", () => {
  const base: ChargeLine = {
    id: "x", chargeType: "Bed", description: "", qty: 1, rate: 1, gstPercent: 0, amount: 1, taxAmount: 0, total: 1,
    serviceDate: "2026-12-10", status: "Posted", billNumber: null, isReversal: false, isReversed: false,
    isManual: false, postedByName: "", postedAt: "", note: null,
  };
  const groups = groupCharges([
    { ...base, id: "1", chargeType: "PackageCover", total: -3000 },
    { ...base, id: "2", chargeType: "Bed", total: 3000 },
    { ...base, id: "3", chargeType: "Package", total: 45000 },
  ]);
  assert.deepEqual(groups.map((g) => g.label), ["Package", "Bed", "Covered by the package"]);
});
