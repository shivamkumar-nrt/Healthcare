import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  PackageSaleError,
  bookablePurchaseOfPackage,
  canSellPackage,
  packageNotBoughtMessage,
  packageSaleErrorField,
  packageSaleFormSchema,
  packageSaleOffer,
  packageSalePlanInput,
  packageSaleQuote,
  packageSittingPatch,
  sellPackage,
  suggestedSaleAmount,
  type PackageSaleApi,
  type PackageSaleTemplate,
} from "./package-sale.helpers.ts";

/*
 * QA A230, second half: "Book" on a package for a patient who has not bought
 * it offers to sell it inside the booking, through the clinic's normal package
 * sale (advise the package as a plan, convert it to billing), then books the
 * first sitting from the new package.
 */

const strip = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const WIZARD = strip(
  fs.readFileSync(
    path.join(import.meta.dirname, "..", "ReceptionBookingWizard.tsx"),
    "utf8",
  ),
);
const DIALOG = strip(
  fs.readFileSync(
    path.join(import.meta.dirname, "SellPackageDialog.tsx"),
    "utf8",
  ),
);

const TEMPLATE: PackageSaleTemplate = {
  id: "template-mp",
  code: "PKG-001",
  name: "Package MP",
  isActive: true,
  validity: 180,
  packagePrice: 2500,
  roomCharges: 0,
  gstPercent: 18,
  individualTotal: 3500,
  procedures: [
    { procedureId: "proc-1", name: "Laser — Full Face", baseCost: 1500, count: 2 },
    { procedureId: "proc-2", name: "Peel", baseCost: 500, count: 1 },
  ],
};

const SELLER = new Set([
  "tenant:patient.advised-plan:create",
  "tenant:patient.advised-plan:convert",
]);

const purchase = (
  id: string,
  procedurePackageId: string | null,
  sittingsRemaining: number,
) => ({ id, procedurePackageId, sittingsRemaining });

test("selling takes both advised-plan rights, once permissions have loaded", () => {
  assert.equal(canSellPackage(SELLER, false), true);
  assert.equal(canSellPackage(SELLER, true), false);
  // Reception holds convert only; Doctors create only.
  assert.equal(
    canSellPackage(new Set(["tenant:patient.advised-plan:convert"]), false),
    false,
  );
  assert.equal(
    canSellPackage(new Set(["tenant:patient.advised-plan:create"]), false),
    false,
  );
});

test("the sale is offered only to a patient without the package, to a user who may sell", () => {
  const base = { procedurePackageId: "template-mp", template: TEMPLATE };
  assert.equal(
    packageSaleOffer({ ...base, packages: [], canSell: true }),
    "sell",
  );
  // Bought, with sittings left: book from it, nothing to sell.
  assert.equal(
    packageSaleOffer({
      ...base,
      packages: [purchase("pp-1", "template-mp", 1)],
      canSell: true,
    }),
    "owned",
  );
  // A used-up purchase has no sitting to book: a new sale is the way on.
  assert.equal(
    packageSaleOffer({
      ...base,
      packages: [purchase("pp-1", "template-mp", 0)],
      canSell: true,
    }),
    "sell",
  );
  // Another package bought does not count.
  assert.equal(
    packageSaleOffer({
      ...base,
      packages: [purchase("pp-2", "template-other", 4)],
      canSell: true,
    }),
    "sell",
  );
  assert.equal(
    packageSaleOffer({ ...base, packages: [], canSell: false }),
    "not-permitted",
  );
  assert.equal(
    packageSaleOffer({
      procedurePackageId: "",
      template: TEMPLATE,
      packages: [],
      canSell: true,
    }),
    "none",
  );
  for (const template of [
    null,
    { ...TEMPLATE, isActive: false },
    { ...TEMPLATE, procedures: [] },
    { ...TEMPLATE, id: "template-other" },
  ]) {
    assert.equal(
      packageSaleOffer({ ...base, template, packages: [], canSell: true }),
      "unavailable",
    );
  }
  assert.equal(
    bookablePurchaseOfPackage([purchase("pp-1", "template-mp", 0)], "template-mp"),
    null,
  );
});

test("a user who may not sell is told who can", () => {
  assert.match(
    packageNotBoughtMessage("Asha Rao", "not-permitted"),
    /Asha Rao has no active purchase.*Director, Admin or Floor Manager can sell it/,
  );
  assert.doesNotMatch(
    packageNotBoughtMessage("Asha Rao", "unavailable"),
    /can sell it/,
  );
});

test("the sale advises the package as the Procedure Record does, priced by the API from the package", () => {
  const input = packageSalePlanInput(TEMPLATE, "Full payment now");
  assert.deepEqual(input, {
    name: "Package MP",
    planType: "PACKAGE",
    items: [
      { procedureId: "proc-1", name: "Laser — Full Face", sessions: 2, rate: 1500 },
      { procedureId: "proc-2", name: "Peel", sessions: 1, rate: 500 },
    ],
    procedurePackageId: "template-mp",
    packageValidity: "6 months",
    discountPercent: 0,
    paymentPlan: "Full payment now",
  });
  // A validity none of the options match falls back to the plan's default.
  assert.equal(
    packageSalePlanInput({ ...TEMPLATE, validity: 45 }, "Per session")
      .packageValidity,
    "6 months",
  );
});

test("the quote is the package price with its GST, and the sittings it buys", () => {
  const quote = packageSaleQuote(TEMPLATE);
  assert.equal(quote.subtotal, 2500);
  assert.equal(quote.taxAmount, 450);
  assert.equal(quote.payable, 2950);
  assert.equal(quote.sittings, 3);
  assert.equal(suggestedSaleAmount("Full payment now", 2950, 3), 2950);
  assert.equal(suggestedSaleAmount("50% now, balance before session 2", 2950, 3), 1475);
  assert.equal(suggestedSaleAmount("Per session", 2950, 3), 983);
});

test("the amount collected is checked against the payable", () => {
  const schema = packageSaleFormSchema(2950);
  const valid = {
    paymentPlan: "Full payment now",
    paymentMode: "UPI",
    amountNow: "2950",
  };
  assert.equal(schema.safeParse(valid).success, true);
  assert.equal(schema.safeParse({ ...valid, amountNow: "0" }).success, true);
  assert.equal(schema.safeParse({ ...valid, amountNow: "3000" }).success, false);
  assert.equal(schema.safeParse({ ...valid, amountNow: "-1" }).success, false);
  assert.equal(schema.safeParse({ ...valid, amountNow: "" }).success, false);
  assert.equal(schema.safeParse({ ...valid, paymentMode: "Cheque" }).success, false);
  assert.equal(
    packageSaleErrorField("Amount collected cannot be more than the payable total."),
    "amountNow",
  );
  assert.equal(packageSaleErrorField("Package is inactive"), null);
});

function fakeApi(overrides: Partial<PackageSaleApi> = {}) {
  const calls: string[] = [];
  const api: PackageSaleApi = {
    createPlan: async (patientId) => {
      calls.push(`create:${patientId}`);
      return { id: "plan-1", status: "ADVISED", estimateNo: "EST/2026/0001" };
    },
    convertPlan: async (patientId, planId, input) => {
      calls.push(`convert:${patientId}:${planId}:${input.amountNow}:${input.paymentMode}`);
      return { invoiceNumber: "INV-20261127-0001", patientPackageId: "pp-new" };
    },
    ...overrides,
  };
  return { api, calls };
}

const FORM = {
  paymentPlan: "Full payment now",
  paymentMode: "Cash",
  amountNow: "2950",
} as const;

test("a sale advises then bills, and hands back the new package", async () => {
  const { api, calls } = fakeApi();
  const sale = await sellPackage(api, {
    patientId: "patient-1",
    template: TEMPLATE,
    form: FORM,
  });
  assert.deepEqual(calls, ["create:patient-1", "convert:patient-1:plan-1:2950:Cash"]);
  assert.deepEqual(sale, {
    planId: "plan-1",
    invoiceNumber: "INV-20261127-0001",
    patientPackageId: "pp-new",
    amountNow: 2950,
  });
});

test("a failed sale carries the server's words, and a retry bills the plan already advised", async () => {
  const { api } = fakeApi({
    createPlan: async () => {
      throw new Error("Package \"Package MP\" is inactive and cannot be advised.");
    },
  });
  await assert.rejects(
    sellPackage(api, { patientId: "patient-1", template: TEMPLATE, form: FORM }),
    (error: unknown) =>
      error instanceof PackageSaleError &&
      error.message === "Package \"Package MP\" is inactive and cannot be advised." &&
      error.planId === null,
  );

  const billing = fakeApi({
    convertPlan: async () => {
      throw new Error("Amount collected cannot be more than the payable total.");
    },
  });
  await assert.rejects(
    sellPackage(billing.api, { patientId: "patient-1", template: TEMPLATE, form: FORM }),
    (error: unknown) =>
      error instanceof PackageSaleError &&
      /Amount collected/.test(error.message) &&
      error.planId === "plan-1",
  );

  const retry = fakeApi();
  await sellPackage(retry.api, {
    patientId: "patient-1",
    template: TEMPLATE,
    form: FORM,
    existingPlanId: "plan-1",
  });
  assert.deepEqual(retry.calls, ["convert:patient-1:plan-1:2950:Cash"]);
});

test("a plan held for a Director is not billed", async () => {
  const { api, calls } = fakeApi({
    createPlan: async () => ({
      id: "plan-2",
      status: "PROVISIONAL",
      estimateNo: "EST/2026/0002",
    }),
  });
  await assert.rejects(
    sellPackage(api, { patientId: "patient-1", template: TEMPLATE, form: FORM }),
    (error: unknown) =>
      error instanceof PackageSaleError &&
      /EST\/2026\/0002 is waiting for a Director/.test(error.message) &&
      error.planId === "plan-2",
  );
  assert.deepEqual(calls, []);
});

test("selecting the sold package is what picking it under From Active Package does", () => {
  const extra = {
    key: "extra-1",
    kind: "procedure" as const,
    id: "proc-9",
    name: "Extra",
    price: 100,
    color: "#000",
  };
  const patch = packageSittingPatch([extra], {
    id: "pp-new",
    procedures: [{ procedureId: "proc-1", procedureName: "Laser — Full Face" }],
  });
  assert.equal(patch.source, "package");
  assert.equal(patch.packageId, "pp-new");
  assert.deepEqual(
    patch.services.map((service) => [service.name, service.prepaid ?? false]),
    [
      ["Extra", false],
      ["Laser — Full Face", true],
    ],
  );
});

test("the wizard offers the sale in the procedure panel and books from the new package", () => {
  // Shown only when the helper says so, inside the procedure panel.
  assert.match(WIZARD, /packageSaleOffer\(\{/);
  assert.match(WIZARD, /canSellPackage\(permissionSlugs, permissionsLoading\)/);
  assert.match(WIZARD, /saleOffer=\{/);
  assert.match(WIZARD, /<SellPackageDialog/);
  // Without the right, the desk is told who can sell it.
  assert.match(WIZARD, /packageNotBoughtMessage\(/);

  // Success: the patient's packages reload and the new one is selected.
  const sale = WIZARD.slice(WIZARD.search(/const handleSellPackage/));
  const body = sale.slice(0, 3000);
  assert.match(body, /sellPackage\(/);
  assert.match(body, /bookingService\.getPatientSnapshot\(/);
  assert.match(body, /sale\.patientPackageId/);
  assert.match(body, /packageSittingPatch\(/);
  // Failure: the plan already advised is kept for the retry, the error goes
  // back to the dialog, and the wizard's own state is not touched.
  const failure = body.slice(body.search(/catch \(error\)/));
  const failureBlock = failure.slice(
    0,
    failure.indexOf("throw error;") + "throw error;".length,
  );
  assert.match(failureBlock, /error\.planId/);
  assert.match(failureBlock, /throw error;$/);
  assert.doesNotMatch(failureBlock, /dispatch\(|setSnapshot\(|setIsSellOpen\(/);
  // Closing the dialog and selecting the package happen only after a sale.
  const success = failure.slice(failureBlock.length);
  assert.match(success, /setIsSellOpen\(false\)/);
  assert.match(success, /packageSeededFor\.current = data/);
});

test("the dialog appears only while the sale is on offer, with its package and quote", () => {
  assert.match(
    WIZARD,
    /\{saleTemplate && saleQuote && selectedPatient \? \(\s*<SellPackageDialog/,
  );
  // The panel renders the offer only on the package source.
  assert.match(WIZARD, /panel\.source === "package" && saleOffer \?/);
  assert.match(WIZARD, /Sell this package/);
});

test("the sale dialog confirms first and shows the server's error without closing", () => {
  assert.match(DIALOG, /useForm<PackageSaleFormValues>/);
  assert.match(DIALOG, /zodResolver\(/);
  assert.match(DIALOG, /packageSaleErrorField\(message\)/);
  assert.match(DIALOG, /setError\(/);
  assert.match(DIALOG, /toast\.error\(message\)/);
  // Names what will happen before anything is billed.
  assert.match(DIALOG, /invoice/i);
  assert.match(DIALOG, /Sell &amp; generate invoice/);
});
