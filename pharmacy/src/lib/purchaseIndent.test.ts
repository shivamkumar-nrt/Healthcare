import assert from "node:assert/strict";
import test from "node:test";

import type { PurchaseIndentDetail, PurchaseIndentItem, QuotationOffer } from "./api/purchaseIndentApi";
import {
  buildIndentPayload,
  buildDirectOrderPayload,
  buildOrdersPayload,
  commonSupplier,
  directOrderLines,
  directOrderSupplier,
  directOrderTotals,
  buildQuotationPayload,
  describeSend,
  initialAwards,
  linesFromSuggestions,
  needsReason,
  previewOrders,
  previewQuoteLine,
  quoteDraftFor,
  quoteProgress,
  type QuoteDraft,
  type QuoteDraftLine,
} from "./purchaseIndent";

/**
 * The indent screens' sums and checks. The landed-cost sum has to match the
 * backend's to the paisa, or the form previews a winner the server disagrees
 * with; the same cases as `pharmacy.purchase-indent.spec.ts` pin that.
 */

const offer = (overrides: Partial<QuotationOffer>): QuotationOffer => ({
  quotationItemId: "qi-a",
  quotationId: "q-a",
  supplierId: "s-a",
  supplierName: "Alpha",
  available: true,
  qty: 10,
  freeQty: 0,
  rate: 100,
  discountPercent: 0,
  gstPercent: 12,
  netRate: 100,
  landedUnitCost: 112,
  total: 1120,
  deliveryDays: 3,
  remarks: null,
  ...overrides,
});

const item = (overrides: Partial<PurchaseIndentItem>): PurchaseIndentItem => ({
  id: "it-1",
  medicineId: "m-1",
  medicineName: "Dolo 650",
  qty: 10,
  notes: null,
  awardedQuotationItemId: null,
  awardReason: null,
  purchaseOrderId: null,
  purchaseOrderCode: null,
  lowestQuotationItemId: null,
  offers: [],
  ...overrides,
});

const indent = (items: PurchaseIndentItem[]): PurchaseIndentDetail => ({
  id: "ind-1",
  code: "PIN-000001",
  status: "Quoted",
  source: "Manual",
  requiredBy: null,
  notes: null,
  closeReason: null,
  createdAt: "2026-09-28T08:00:00Z",
  sentAt: null,
  closedAt: null,
  itemCount: items.length,
  orderedCount: 0,
  supplierCount: 2,
  quotedCount: 2,
  purchaseOrderCodes: [],
  actions: {
    editItems: false,
    addSuppliers: true,
    recordQuotes: true,
    order: true,
    directOrder: true,
    close: true,
    cancel: true,
  },
  items,
  quotations: [],
  purchaseOrders: [],
});

const quoteLine = (overrides: Partial<QuoteDraftLine>): QuoteDraftLine => ({
  indentItemId: "it-1",
  medicineName: "Dolo 650",
  askedQty: 10,
  available: true,
  qty: "10",
  freeQty: "",
  rate: "100",
  discountPercent: "",
  gstPercent: "12",
  remarks: "",
  ...overrides,
});

const quoteDraft = (lines: QuoteDraftLine[]): QuoteDraft => ({
  supplierRef: "",
  quotedOn: "2026-09-28",
  validUntil: "",
  deliveryDays: "",
  paymentTerms: "",
  notes: "",
  lines,
});

test("an indent needs lines with whole quantities", () => {
  const draft = { requiredBy: "", notes: " ", supplierIds: [], lines: [] };
  assert.equal(buildIndentPayload(draft).error, "Add at least one item to the indent.");
  const line = { key: "k", medicineId: "m-1", medicineName: "Dolo 650", qty: "2.5", notes: "" };
  assert.match(buildIndentPayload({ ...draft, lines: [line] }).error ?? "", /whole number/);
  assert.deepEqual(
    buildIndentPayload({ ...draft, requiredBy: "2026-10-01", supplierIds: ["s-1"], lines: [{ ...line, qty: "4" }] }, "Reorder")
      .payload,
    { source: "Reorder", items: [{ medicineId: "m-1", qty: 4 }], requiredBy: "2026-10-01", supplierIds: ["s-1"] },
  );
});

test("ticked suggestions become lines at the suggested quantity", () => {
  assert.deepEqual(
    linesFromSuggestions([
      { medicineId: "m-1", medicineName: "Dolo 650", suggestedQty: 10 },
      { medicineId: "m-2", medicineName: "Nothing needed", suggestedQty: 0 },
    ]).map((line) => [line.medicineId, line.qty]),
    [["m-1", "10"]],
  );
});

test("an indent line counts packs, not the loose units suggested", () => {
  // 155 tablets at 10 a strip is 16 strips to ask for, in strips.
  assert.deepEqual(
    linesFromSuggestions([
      {
        medicineId: "m-1",
        medicineName: "Dolo 650",
        suggestedQty: 155,
        suggestedPacks: 16,
        unitsPerPurchaseUnit: 10,
        purchaseUnitLabel: "Strip",
      },
      { medicineId: "m-2", medicineName: "Older server", suggestedQty: 155, unitsPerPurchaseUnit: 10 },
    ]).map((line) => [line.qty, line.unitLabel]),
    [
      ["16", "Strip"],
      ["16", ""],
    ],
  );
});

test("the quote preview is the backend's sum, free units included", () => {
  assert.deepEqual(previewQuoteLine(quoteLine({ discountPercent: "10" })), {
    netRate: 90, amount: 900, gstAmount: 108, total: 1008, landedUnitCost: 100.8,
  });
  assert.equal(previewQuoteLine(quoteLine({ freeQty: "2" })).landedUnitCost, 93.3333);
  assert.equal(previewQuoteLine(quoteLine({ available: false })).total, 0);
});

test("a quotation line needs a rate and quantity unless it is not available", () => {
  assert.match(buildQuotationPayload(quoteDraft([quoteLine({ rate: "" })])).error ?? "", /enter the quantity and rate/);
  assert.match(buildQuotationPayload(quoteDraft([quoteLine({ discountPercent: "120" })])).error ?? "", /discount/);
  assert.match(
    buildQuotationPayload(quoteDraft([quoteLine({ available: false })])).error ?? "",
    /Mark the quotation declined/,
  );
  const built = buildQuotationPayload({
    ...quoteDraft([quoteLine({ freeQty: "1" }), quoteLine({ indentItemId: "it-2", available: false, rate: "" })]),
    deliveryDays: "3",
    supplierRef: " SD/45 ",
  });
  assert.equal(built.error, null);
  assert.deepEqual(built.payload?.lines, [
    { indentItemId: "it-1", available: true, qty: 10, freeQty: 1, rate: 100, discountPercent: 0, gstPercent: 12 },
    { indentItemId: "it-2", available: false, qty: 0, rate: 0 },
  ]);
  assert.equal(built.payload?.deliveryDays, 3);
  assert.equal(built.payload?.supplierRef, "SD/45");
});

test("a quotation cannot expire before it was given", () => {
  assert.match(
    buildQuotationPayload({ ...quoteDraft([quoteLine({})]), validUntil: "2026-09-01" }).error ?? "",
    /valid until a date before/,
  );
});

test("a recorded quotation reopens with what was entered", () => {
  const detail = indent([
    item({ offers: [offer({ quotationId: "q-a", freeQty: 2, discountPercent: 5 })] }),
    item({ id: "it-2", medicineName: "Cetirizine", qty: 4 }),
  ]);
  const draft = quoteDraftFor(
    detail,
    { id: "q-a", status: "Received", quotedOn: "2026-09-27", deliveryDays: 2, supplierRef: null, validUntil: null, paymentTerms: null, notes: null } as never,
    "2026-09-28",
  );
  assert.equal(draft.quotedOn, "2026-09-27");
  assert.equal(draft.deliveryDays, "2");
  assert.deepEqual(
    draft.lines.map((line) => [line.medicineName, line.qty, line.rate, line.freeQty, line.discountPercent]),
    [
      ["Dolo 650", "10", "100", "2", "5"],
      ["Cetirizine", "4", "", "", ""],
    ],
  );
});

test("the comparison pre-picks the lowest offer and asks why when another is chosen", () => {
  const low = offer({ quotationItemId: "low", quotationId: "q-b", supplierName: "Beta", landedUnitCost: 100, total: 1000 });
  const dear = offer({ quotationItemId: "dear", landedUnitCost: 112 });
  const open = item({ offers: [dear, low], lowestQuotationItemId: "low" });
  const ordered = item({ id: "it-2", purchaseOrderId: "po-1", offers: [low], lowestQuotationItemId: "low" });
  const detail = indent([open, ordered]);

  const choices = initialAwards(detail);
  assert.deepEqual(choices, { "it-1": { quotationItemId: "low", reason: "" } });
  assert.equal(needsReason(open, "low"), false);
  assert.equal(needsReason(open, "dear"), true);

  const swapped = { "it-1": { quotationItemId: "dear", reason: "" } };
  assert.match(buildOrdersPayload(detail, swapped, "2026-09-28", "").error ?? "", /say why/);
  assert.deepEqual(
    buildOrdersPayload(detail, { "it-1": { quotationItemId: "dear", reason: "Delivers today" } }, "2026-09-28", "2026-09-30")
      .payload,
    {
      orderDate: "2026-09-28",
      expectedDelivery: "2026-09-30",
      awards: [{ indentItemId: "it-1", quotationItemId: "dear", reason: "Delivers today" }],
    },
  );
  assert.deepEqual(previewOrders(detail, choices), [{ supplierName: "Beta", quotationId: "q-b", lines: 1, total: 1000 }]);
});

test("ordering needs at least one line chosen and a sensible delivery date", () => {
  const detail = indent([item({ offers: [offer({})], lowestQuotationItemId: "qi-a" })]);
  assert.match(buildOrdersPayload(detail, { "it-1": { quotationItemId: null, reason: "" } }, "2026-09-28", "").error ?? "", /at least one/);
  assert.match(buildOrdersPayload(detail, initialAwards(detail), "2026-09-28", "2026-09-01").error ?? "", /before the order date/);
});

test("a send says what went and what did not, in words", () => {
  const words = describeSend(
    {
      attempts: [
        { channel: "whatsapp", status: "SENT", reason: null },
        { channel: "email", status: "SKIPPED", reason: "missing_email_recipient" },
      ],
    },
    (reason) => (reason === "missing_email_recipient" ? "No email address" : String(reason)),
  );
  assert.equal(words.sent, "Request sent by WhatsApp.");
  assert.equal(words.notSent, "Not sent by email: No email address.");
  assert.equal(quoteProgress({ supplierCount: 0, quotedCount: 0 }), "No suppliers yet");
  assert.equal(quoteProgress({ supplierCount: 3, quotedCount: 1 }), "1 of 3 quoted");
});

test("a direct order starts from the open lines and needs a supplier and real rates", () => {
  const detail = indent([
    item({ id: "it-1", medicineName: "Dolo 650", qty: 10 }),
    item({ id: "it-2", medicineName: "Cetirizine", qty: 5, purchaseOrderId: "po-1" }),
  ]);
  const lines = directOrderLines(detail);
  assert.deepEqual(lines.map((line) => [line.indentItemId, line.qty, line.include]), [["it-1", "10", true]]);

  const draft = { supplierId: "", orderDate: "2026-09-28", expectedDelivery: "", notes: "", lines };
  assert.equal(buildDirectOrderPayload(draft).error, "Pick the supplier to order from.");
  assert.match(buildDirectOrderPayload({ ...draft, supplierId: "s-1" }).error ?? "", /cannot be at 0/);

  const priced = [{ ...lines[0], unitPrice: "75", gstPercent: "12" }];
  assert.deepEqual(directOrderTotals(priced), { subtotal: 750, gstAmount: 90, total: 840 });
  assert.deepEqual(buildDirectOrderPayload({ ...draft, supplierId: "s-1", notes: " urgent ", lines: priced }).payload, {
    supplierId: "s-1",
    orderDate: "2026-09-28",
    notes: "urgent",
    lines: [{ indentItemId: "it-1", qty: 10, unitPrice: 75, gstPercent: 12 }],
  });
  assert.equal(
    buildDirectOrderPayload({ ...draft, supplierId: "s-1", lines: [{ ...priced[0], include: false }] }).error,
    "Tick at least one item to order.",
  );
});

test("the suggested supplier is the one every item prefers, else none", () => {
  assert.equal(commonSupplier(["s-1", null, "s-1"]), "s-1");
  assert.equal(commonSupplier(["s-1", "s-2"]), "");
  assert.equal(commonSupplier([null, undefined]), "");
});

test("a direct order does not suggest a supplier this indent already heard cannot supply", () => {
  const notAvailable = offer({ supplierId: "s-a", available: false });
  // Quoted an open item as not available.
  assert.equal(directOrderSupplier(indent([item({ offers: [notAvailable] })]), ["s-a"]), "");
  // The same answer on a line already ordered elsewhere no longer matters.
  assert.equal(
    directOrderSupplier(indent([item({ offers: [notAvailable], purchaseOrderId: "po-1" }), item({ id: "it-2" })]), [
      "s-a",
    ]),
    "s-a",
  );
  // Declined to quote at all.
  const declined = {
    ...indent([item({})]),
    quotations: [{ supplierId: "s-a", status: "Declined" } as PurchaseIndentDetail["quotations"][number]],
  };
  assert.equal(directOrderSupplier(declined, ["s-a"]), "");
  // Quoted it, or never asked: still the item master's preferred supplier.
  assert.equal(directOrderSupplier(indent([item({ offers: [offer({ supplierId: "s-a" })] })]), ["s-a"]), "s-a");
  assert.equal(directOrderSupplier(indent([item({})]), ["s-a", "s-b"]), "");
});
