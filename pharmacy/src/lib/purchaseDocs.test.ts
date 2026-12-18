import assert from "node:assert/strict";
import test from "node:test";

import {
  OPEN_ORDERS,
  billDraftFromUnbilled,
  billDraftTotals,
  buildPurchaseOrderPayload,
  buildReceivePayload,
  receiptBillFigures,
  buildSupplierBillPayload,
  canEditPurchaseOrder,
  canReceivePurchaseOrder,
  comparePurchaseOrderWithReceipts,
  describeBatchWarnings,
  describeImportResult,
  draftFromPurchaseOrder,
  emptyBillDraft,
  isImportableFile,
  pendingQty,
  planPayment,
  poDraftTotals,
  purchaseOrderActions,
  purchaseOrderQuery,
  receiptsForOrder,
  receiveDraftLines,
  sortRows,
  suggestedOrderPacks,
  type PoDraft,
  type ReceiveHeader,
} from "./purchaseDocs";
import type { PurchaseOrder } from "./pharmacyApi";
import type { GoodsReceiptDetail, GoodsReceiptRow, SupplierBill } from "./api/purchaseApi";

/**
 * The purchase documents screens send exactly what the DTOs declare, and the
 * checks between an order, its receipts and its bills are worked out here —
 * the API has no match of its own.
 */

function order(overrides: Partial<PurchaseOrder> = {}): PurchaseOrder {
  return {
    id: "po-1",
    code: "PO-000001",
    supplierId: "sup-1",
    supplierName: "Acme Pharma",
    orderDate: "2026-09-01",
    expectedDelivery: null,
    receivedDate: null,
    status: "Ordered",
    subtotal: 1000,
    gstAmount: 120,
    totalAmount: 1120,
    notes: null,
    items: [
      {
        id: "line-1",
        medicineId: "med-1",
        medicineName: "Paracetamol 500",
        qty: 10,
        receivedQty: 0,
        unitPrice: 50,
        gstPercent: 12,
        amount: 500,
      },
      {
        id: "line-2",
        medicineId: "med-2",
        medicineName: "Cetirizine 10",
        qty: 20,
        receivedQty: 5,
        unitPrice: 25,
        gstPercent: 12,
        amount: 500,
      },
    ],
    ...overrides,
  };
}

const HEADER: ReceiveHeader = {
  receivedDate: "2026-09-10",
  supplierInvoiceNo: " INV-9 ",
  supplierInvoiceDate: "2026-09-09",
  warehouseId: "",
  notes: "",
};

// ── workflow ────────────────────────────────────────────────────────────────

test("a draft can be ordered or cancelled; a part-received order can only be closed short", () => {
  assert.deepEqual(purchaseOrderActions("Draft").map((a) => a.status), ["Ordered", "Cancelled"]);
  assert.deepEqual(purchaseOrderActions("Ordered").map((a) => a.status), ["Draft", "Cancelled"]);
  const partial = purchaseOrderActions("Partially Received");
  assert.deepEqual(partial.map((a) => a.status), ["Received"]);
  assert.ok(partial[0].confirm, "closing short asks first");
  assert.deepEqual(purchaseOrderActions("Received"), []);
  assert.deepEqual(purchaseOrderActions("Cancelled"), [], "a cancelled order is never reopened");
});

test("editing stops at Ordered and receiving stops at Received or Cancelled, as the service does", () => {
  assert.equal(canEditPurchaseOrder("Draft"), true);
  assert.equal(canEditPurchaseOrder("Ordered"), true);
  assert.equal(canEditPurchaseOrder("Partially Received"), false);
  assert.equal(canReceivePurchaseOrder("Partially Received"), true);
  assert.equal(canReceivePurchaseOrder("Received"), false);
  assert.equal(canReceivePurchaseOrder("Cancelled"), false);
  assert.equal(pendingQty({ qty: 10, receivedQty: 12 }), 0, "never negative");
});

// ── list query ──────────────────────────────────────────────────────────────

test("the list query uses only the filters the pagination config declares", () => {
  const query = purchaseOrderQuery({
    search: "  PO-12 ",
    status: "Ordered",
    supplierId: "sup-1",
    dateFrom: "2026-09-01",
    dateTo: "2026-09-30",
    page: 2,
    limit: 25,
    sortBy: "orderDate:DESC",
  });
  assert.deepEqual(query, {
    page: 2,
    limit: 25,
    sortBy: "orderDate:DESC",
    search: "PO-12",
    "filter.status": "$eq:Ordered",
    "filter.supplierId": "$eq:sup-1",
    "filter.orderDate": ["$gte:2026-09-01", "$lte:2026-09-30"],
  });
});

test("'still expected' is every status an order can be received in", () => {
  assert.equal(
    purchaseOrderQuery({ status: OPEN_ORDERS })["filter.status"],
    "$in:Draft,Ordered,Partially Received",
  );
  const bare = purchaseOrderQuery({});
  assert.equal(bare["filter.status"], undefined);
  assert.equal(bare["filter.orderDate"], undefined);
  assert.equal(bare.search, undefined);
});

// ── order form ──────────────────────────────────────────────────────────────

function draft(overrides: Partial<PoDraft> = {}): PoDraft {
  return {
    supplierId: "sup-1",
    orderDate: "2026-09-01",
    expectedDelivery: "",
    notes: "",
    lines: [
      { key: "a", medicineId: "med-1", medicineName: "Paracetamol 500", qty: "10", unitPrice: "12.5", gstPercent: "12" },
      { key: "b", medicineId: "med-2", medicineName: "Cetirizine 10", qty: "3", unitPrice: "10", gstPercent: "" },
    ],
    ...overrides,
  };
}

test("order totals are qty × rate with GST on top, as computePurchaseOrderTotals makes them", () => {
  assert.deepEqual(poDraftTotals(draft().lines), { subtotal: 155, gstAmount: 15, totalAmount: 170 });
  assert.deepEqual(poDraftTotals([]), { subtotal: 0, gstAmount: 0, totalAmount: 0 });
});

test("an order payload carries exactly the DTO's fields, blanks left out", () => {
  const built = buildPurchaseOrderPayload(draft({ notes: "  urgent " }));
  assert.equal(built.error, null);
  assert.deepEqual(built.payload, {
    supplierId: "sup-1",
    orderDate: "2026-09-01",
    notes: "urgent",
    items: [
      { medicineId: "med-1", qty: 10, unitPrice: 12.5, gstPercent: 12 },
      { medicineId: "med-2", qty: 3, unitPrice: 10, gstPercent: 0 },
    ],
  });
});

test("an order is refused in words before the API refuses it", () => {
  assert.match(buildPurchaseOrderPayload(draft({ supplierId: "" })).error ?? "", /supplier/);
  assert.match(buildPurchaseOrderPayload(draft({ lines: [] })).error ?? "", /at least one item/);
  assert.match(
    buildPurchaseOrderPayload(draft({ expectedDelivery: "2026-08-01" })).error ?? "",
    /before the order date/,
  );
  const fractional = draft();
  fractional.lines[0].qty = "2.5";
  assert.match(buildPurchaseOrderPayload(fractional).error ?? "", /Paracetamol 500: .*whole number/);
  const badRate = draft();
  badRate.lines[1].unitPrice = "-1";
  assert.match(buildPurchaseOrderPayload(badRate).error ?? "", /Cetirizine 10: enter a rate/);
});

test("an order line with no rate goes out at 0, the rate on the bill", () => {
  const onBill = draft();
  onBill.lines[1].unitPrice = "";
  const built = buildPurchaseOrderPayload(onBill);
  assert.equal(built.error, null);
  assert.equal((built.payload as { items: Array<{ unitPrice: number }> }).items[1].unitPrice, 0);
});

test("an order loads back into the form with its dates trimmed to days", () => {
  const loaded = draftFromPurchaseOrder(order({ orderDate: "2026-09-01T00:00:00.000Z", notes: null }));
  assert.equal(loaded.orderDate, "2026-09-01");
  assert.equal(loaded.expectedDelivery, "");
  assert.equal(loaded.notes, "");
  assert.deepEqual(loaded.lines[1], {
    key: "line-2",
    medicineId: "med-2",
    medicineName: "Cetirizine 10",
    // No pack label on the stored line: the quantity is shown bare.
    unitLabel: "",
    qty: "20",
    unitPrice: "25",
    gstPercent: "12",
  });
  // With one, the form says what the quantity counts.
  const labelled = order();
  labelled.items[1] = { ...labelled.items[1], purchaseUnitLabel: "Strip" };
  assert.equal(draftFromPurchaseOrder(labelled).lines[1].unitLabel, "Strip");
  assert.equal(receiveDraftLines(labelled)[0]?.unitLabel !== undefined, true);
});

// ── receiving ───────────────────────────────────────────────────────────────

test("the receive form starts with what is still pending on each line", () => {
  const lines = receiveDraftLines(
    order({
      items: [
        ...order().items,
        {
          id: "line-3",
          medicineId: "med-3",
          medicineName: "Done already",
          qty: 4,
          receivedQty: 4,
          unitPrice: 1,
          gstPercent: 0,
          amount: 4,
        },
      ],
    }),
  );
  assert.deepEqual(lines.map((line) => [line.itemId, line.pending, line.receivedQty]), [
    ["line-1", 10, "10"],
    ["line-2", 15, "15"],
  ]);
});

test("the receive form pre-fills the free goods still owed on each line", () => {
  const [fresh, partReceived] = order().items;
  const lines = receiveDraftLines(
    order({
      items: [
        { ...fresh, freeQty: 2 },
        { ...partReceived, freeQty: 3, receivedFreeQty: 1 },
        { ...partReceived, id: "line-3", freeQty: 3, receivedFreeQty: 3 },
      ],
    }),
  );
  assert.deepEqual(lines.map((line) => [line.itemId, line.freeQty]), [
    ["line-1", "2"],
    ["line-2", "2"],
    ["line-3", ""],
  ]);
  // An order line without a scheme, or one from before the field existed.
  assert.equal(receiveDraftLines(order())[0].freeQty, "");
});

test("the MRP is typed per pack and sent per loose unit", () => {
  const lines = receiveDraftLines(order());
  // A strip of 10 printed at 120: the batch sells a tablet at 12.
  lines[0] = { ...lines[0], batchNo: "B-1", expiryText: "03/27", mrp: "120", unitsPerPack: 10 };
  lines[1] = { ...lines[1], receivedQty: "0" };
  const built = buildReceivePayload(lines, HEADER);
  assert.equal(built.error, null);
  assert.equal(built.payload?.items[0]?.mrp, 12);
});

test("a receipt sends batch, expiry and rate for each line received and skips the rest", () => {
  const lines = receiveDraftLines(order());
  lines[0] = { ...lines[0], batchNo: " B-1 ", expiryText: "03/27", freeQty: "1", mrp: "80", unitPrice: "49.999" };
  lines[1] = { ...lines[1], receivedQty: "0" };
  const built = buildReceivePayload(lines, HEADER);
  assert.equal(built.error, null);
  assert.deepEqual(built.payload, {
    items: [
      {
        itemId: "line-1",
        receivedQty: 10,
        unitPrice: 50,
        batchNo: "B-1",
        expiryDate: "2027-03-31",
        freeQty: 1,
        mrp: 80,
      },
    ],
    receivedDate: "2026-09-10",
    supplierInvoiceNo: "INV-9",
    supplierInvoiceDate: "2026-09-09",
  });
});

test("a receipt is refused for more than is pending, a missing batch or an unreadable expiry", () => {
  const lines = receiveDraftLines(order());
  const base = { ...lines[1], batchNo: "B", expiryText: "12/27" };
  assert.match(
    buildReceivePayload([{ ...base, receivedQty: "16" }], HEADER).error ?? "",
    /only 15 still pending/,
  );
  assert.match(buildReceivePayload([{ ...base, batchNo: " " }], HEADER).error ?? "", /batch number/);
  assert.match(buildReceivePayload([{ ...base, expiryText: "13/27" }], HEADER).error ?? "", /expiry/);
  assert.match(buildReceivePayload([{ ...base, receivedQty: "" }], HEADER).error ?? "", /at least one line/);
  assert.match(
    buildReceivePayload([base], { ...HEADER, supplierInvoiceDate: "2026-09-11" }).error ?? "",
    /dated after/,
  );
});

// ── order vs receipts ───────────────────────────────────────────────────────

function receipt(lines: GoodsReceiptDetail["items"], id = "grn-1"): GoodsReceiptDetail {
  return {
    id,
    code: id.toUpperCase(),
    receiptDate: "2026-09-10",
    supplierId: "sup-1",
    supplierInvoiceNo: "INV-9",
    supplierInvoiceDate: null,
    purchaseOrderId: "po-1",
    chargedQty: 0,
    freeQty: 0,
    totalValue: "0",
    lineCount: lines.length,
    receivedBy: null,
    notes: null,
    items: lines,
  };
}

function receiptLine(medicineId: string, chargedQty: number, unitPrice: string, batchNo = "B"): GoodsReceiptDetail["items"][number] {
  return {
    id: `${medicineId}-${batchNo}`,
    medicineId,
    medicineName: medicineId,
    batchId: null,
    batchNo,
    expiryDate: "2027-03-31",
    chargedQty,
    freeQty: 1,
    unitPrice,
    amount: "0",
    mrp: null,
  };
}

test("the check adds up every receipt per item and compares it with the order", () => {
  const po = order({
    items: [
      { ...order().items[0], receivedQty: 10 },
      { ...order().items[1], receivedQty: 5 },
    ],
  });
  const check = comparePurchaseOrderWithReceipts(po, [
    receipt([receiptLine("med-1", 6, "50", "B1"), receiptLine("med-2", 5, "27")]),
    receipt([receiptLine("med-1", 4, "50", "B2")], "grn-2"),
  ]);
  const [para, cet] = check.rows;
  assert.equal(para.qtyCheck, "complete");
  assert.equal(para.receiptQty, 10);
  assert.equal(para.receiptFreeQty, 2);
  assert.deepEqual(para.batches, ["B1", "B2"]);
  assert.equal(para.registerGap, false);
  assert.equal(para.rateFlag, false);

  assert.equal(cet.qtyCheck, "short");
  assert.equal(cet.rateDiffPercent, 8);
  assert.equal(cet.rateFlag, true, "8% over the order is past the 2% tolerance");

  assert.deepEqual(check.summary, {
    lineCount: 2,
    receiptCount: 2,
    orderedValue: 1000,
    receivedValue: 635,
    shortLines: 1,
    overLines: 0,
    rateFlags: 1,
    registerGaps: 0,
  });
});

test("a receipt older than the register shows as a gap, and an unordered item as not ordered", () => {
  const po = order({ items: [{ ...order().items[1], receivedQty: 5 }] });
  const check = comparePurchaseOrderWithReceipts(po, [receipt([receiptLine("med-9", 2, "10")])]);
  const cet = check.rows.find((row) => row.medicineId === "med-2");
  const extra = check.rows.find((row) => row.medicineId === "med-9");
  assert.equal(cet?.registerGap, true, "the order says 5 arrived, no receipt says so");
  assert.equal(cet?.receiptRate, null);
  assert.equal(extra?.qtyCheck, "not-ordered");
  assert.equal(check.summary.overLines, 1);
});

test("only the register rows written for this order are its receipts", () => {
  const rows = [
    { id: "a", purchaseOrderId: "po-1" },
    { id: "b", purchaseOrderId: null },
    { id: "c", purchaseOrderId: "po-2" },
  ] as GoodsReceiptRow[];
  assert.deepEqual(receiptsForOrder(rows, "po-1").map((row) => row.id), ["a"]);
});

// ── bills ───────────────────────────────────────────────────────────────────

test("a bill total is taxable value plus every charge, round-off either way", () => {
  const draftBill = {
    ...emptyBillDraft("2026-09-10"),
    subtotal: "1000",
    discountAmount: "100",
    cgstAmount: "54",
    sgstAmount: "54",
    freightAmount: "20",
    roundOffAmount: "-0.4",
  };
  assert.deepEqual(billDraftTotals(draftBill), { taxableValue: 900, totalAmount: 1027.6 });
});

test("a bill payload sends only the amounts filled in", () => {
  const built = buildSupplierBillPayload({
    ...emptyBillDraft("2026-09-10"),
    supplierId: "sup-1",
    supplierBillNo: " ACM/1188 ",
    subtotal: "1000",
    cgstAmount: "60",
    sgstAmount: "60",
    roundOffAmount: "-0.5",
  });
  assert.equal(built.error, null);
  assert.deepEqual(built.payload, {
    supplierId: "sup-1",
    supplierBillNo: "ACM/1188",
    billDate: "2026-09-10",
    subtotal: 1000,
    cgstAmount: 60,
    sgstAmount: 60,
    roundOffAmount: -0.5,
  });
});

test("a bill is refused as the service refuses it", () => {
  const good = { ...emptyBillDraft("2026-09-10"), supplierId: "s", supplierBillNo: "1", subtotal: "100" };
  assert.match(buildSupplierBillPayload({ ...good, dueDate: "2026-09-01" }).error ?? "", /fall due before/);
  assert.match(buildSupplierBillPayload({ ...good, discountAmount: "101" }).error ?? "", /Discount cannot exceed/);
  assert.match(buildSupplierBillPayload({ ...good, subtotal: "0" }).error ?? "", /worth something/);
  assert.match(buildSupplierBillPayload({ ...good, freightAmount: "-1" }).error ?? "", /cannot be negative/);
  assert.match(buildSupplierBillPayload({ ...good, supplierBillNo: " " }).error ?? "", /bill number/);
});

test("a bill started from an unbilled receipt carries its invoice number, so the receipt clears", () => {
  const fromReceipt = billDraftFromUnbilled(
    {
      source: "receipt",
      id: "grn-1",
      code: "GRN-000004",
      receivedOn: "2026-09-10",
      supplierId: "sup-1",
      supplierName: "Acme",
      supplierInvoiceNo: "INV-9",
      value: 1250.5,
      cgst: 75.03,
      sgst: 75.03,
      igst: 0,
    },
    { purchaseOrderId: "po-1" },
  );
  assert.equal(fromReceipt.supplierBillNo, "INV-9");
  assert.equal(fromReceipt.billDate, "2026-09-10");
  assert.equal(fromReceipt.subtotal, "1250.5");
  assert.equal(fromReceipt.purchaseOrderId, "po-1");
  // The GST comes with the goods value, so the bill is not saved short of it.
  assert.equal(fromReceipt.cgstAmount, "75.03");
  assert.equal(fromReceipt.sgstAmount, "75.03");
  assert.equal(fromReceipt.igstAmount, "");

  const fromOrder = billDraftFromUnbilled({
    source: "purchase-order",
    id: "po-7",
    code: "PO-000007",
    receivedOn: "2026-08-01",
    supplierId: "sup-1",
    supplierName: "Acme",
    supplierInvoiceNo: null,
    value: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
  });
  assert.equal(fromOrder.purchaseOrderId, "po-7");
  assert.equal(fromOrder.supplierBillNo, "");
  assert.equal(fromOrder.subtotal, "");
});

// ── payments ────────────────────────────────────────────────────────────────

function bill(overrides: Partial<SupplierBill>): SupplierBill {
  return {
    id: "b",
    code: "SBL-1",
    supplierId: "sup-1",
    supplierName: "Acme",
    supplierBillNo: "1",
    billDate: "2026-08-01",
    dueDate: null,
    purchaseOrderId: null,
    subtotal: 0,
    discountAmount: 0,
    taxableValue: 0,
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    cessAmount: 0,
    freightAmount: 0,
    otherCharges: 0,
    roundOffAmount: 0,
    totalAmount: 0,
    paidAmount: 0,
    outstandingAmount: 0,
    status: "Unpaid",
    notes: null,
    ...overrides,
  };
}

test("a payment clears the picked bills oldest due first and keeps the rest on account", () => {
  const plan = planPayment(
    [
      bill({ id: "late", supplierBillNo: "L", dueDate: "2026-09-30", outstandingAmount: 300 }),
      bill({ id: "early", supplierBillNo: "E", dueDate: "2026-09-05", outstandingAmount: 200 }),
    ],
    600,
  );
  assert.equal(plan.error, null);
  assert.equal(plan.outstanding, 500);
  assert.deepEqual(plan.allocations, [
    { billId: "early", billNo: "E", amount: 200 },
    { billId: "late", billNo: "L", amount: 300 },
  ]);
  assert.equal(plan.unallocated, 100);

  const partial = planPayment(
    [
      bill({ id: "late", supplierBillNo: "L", dueDate: "2026-09-30", outstandingAmount: 300 }),
      bill({ id: "early", supplierBillNo: "E", dueDate: "2026-09-05", outstandingAmount: 200 }),
    ],
    250,
  );
  assert.deepEqual(partial.allocations.map((row) => row.amount), [200, 50]);
  assert.equal(partial.unallocated, 0);
});

test("a payment is refused across suppliers, with no amount, or with nothing owed", () => {
  assert.match(
    planPayment([bill({ supplierId: "a", outstandingAmount: 1 }), bill({ supplierId: "b", outstandingAmount: 1 })], 1)
      .error ?? "",
    /one supplier/,
  );
  assert.match(planPayment([bill({ outstandingAmount: 10 })], null).error ?? "", /amount/);
  assert.match(planPayment([bill({ status: "Paid", outstandingAmount: 0 })], 5).error ?? "", /Nothing is outstanding/);
  assert.match(planPayment([], 5).error ?? "", /at least one bill/);
});

// ── imports and sorting ─────────────────────────────────────────────────────

test("only the formats the importers parse are offered", () => {
  assert.equal(isImportableFile("invoice.CSV"), true);
  assert.equal(isImportableFile("invoice.xlsx"), true);
  assert.equal(isImportableFile("invoice.pdf"), false);
  assert.equal(isImportableFile("noextension"), false);
});

test("an import result says what was written and what was refused", () => {
  assert.equal(
    describeImportResult(
      { createdCount: 2, updatedCount: 0, successCount: 12, failureCount: 1, rowErrors: [], receipts: ["GRN-1", "GRN-2"] },
      "receipts",
    ),
    "2 goods receipts created (GRN-1, GRN-2), 12 rows read, 1 row refused.",
  );
  assert.equal(
    describeImportResult({ createdCount: 3, updatedCount: 1, successCount: 4, failureCount: 0, rowErrors: [] }, "suppliers"),
    "3 suppliers added, 1 updated, 4 rows read.",
  );
  assert.equal(
    describeImportResult(
      {
        createdCount: 386,
        updatedCount: 162,
        successCount: 548,
        failureCount: 0,
        rowErrors: [],
        skippedRows: [{ row: 70, message: "service" }],
      },
      "items",
    ),
    "386 items added, 162 updated, 548 rows read, 1 skipped.",
  );
  assert.equal(describeImportResult(null, "x"), "The import returned nothing.");
});

test("rows sort by number or text, stable, with blanks last either way", () => {
  const rows = [
    { id: "a", value: 10, name: "b" },
    { id: "b", value: null, name: "" },
    { id: "c", value: 2, name: "A" },
    { id: "d", value: 10, name: "c" },
  ];
  assert.deepEqual(sortRows(rows, (row) => row.value, "ASC").map((row) => row.id), ["c", "a", "d", "b"]);
  assert.deepEqual(sortRows(rows, (row) => row.value, "DESC").map((row) => row.id), ["a", "d", "c", "b"]);
  assert.deepEqual(sortRows(rows, (row) => row.name, "ASC").map((row) => row.id), ["c", "a", "d", "b"]);
});

test("Order now tops stock up to twice the alert level, in whole packs", () => {
  // Alert at 50 tablets, 12 on hand, strips of 10: 100 - 12 = 88 → 9 strips.
  assert.equal(suggestedOrderPacks({ stockQty: 12, minStockLevel: 50, reorderLevel: 50, unitsPerPurchaseUnit: 10 }), 9);
  // The higher of the two old levels counts.
  assert.equal(suggestedOrderPacks({ stockQty: 0, minStockLevel: 0, reorderLevel: 15, unitsPerPurchaseUnit: 15 }), 2);
  // No alert level, or already well stocked: one pack to start from.
  assert.equal(suggestedOrderPacks({ stockQty: 0, minStockLevel: 0, reorderLevel: 0, unitsPerPurchaseUnit: 10 }), 1);
  assert.equal(suggestedOrderPacks({ stockQty: 500, minStockLevel: 50, unitsPerPurchaseUnit: 10 }), 1);
  // Negative stock is read as none.
  assert.equal(suggestedOrderPacks({ stockQty: -5, minStockLevel: 10, unitsPerPurchaseUnit: 1 }), 20);
});

test("a goods receipt adds up like its bill: discounts rebuilt, GST and round-off from the receipt", () => {
  // Essen's first line, saved with its bill figures.
  const essen = receiptBillFigures({
    items: [
      { chargedQty: 20, unitPrice: "285.66", amount: "5713.22", billRate: "382.86", discountPercent: "3.00", schemePercent: "23.08", gstAmount: "285.66" },
    ],
  });
  assert.equal(essen.hasBillFigures, true);
  assert.equal(essen.gross, 7657.2);
  assert.equal(essen.scheme, 1767.28);
  assert.equal(essen.discount, 176.7);
  assert.equal(essen.taxable, 5713.22);
  assert.equal(essen.payable, 5999);

  // Kaavil: the cash discount is the receipt's, not the line's.
  const kaavil = receiptBillFigures({
    cashDiscountPercent: "10.00",
    items: [{ chargedQty: 10, unitPrice: 315.03, amount: 3150.3, billRate: 432.14, discountPercent: 19, gstAmount: 567.05 }],
  });
  assert.equal(kaavil.cash, 350.03);
  assert.equal(kaavil.payable, 3717);

  // An older receipt with no bill figures still totals at its amounts.
  const older = receiptBillFigures({ items: [{ chargedQty: 4, unitPrice: 10, amount: 40 }] });
  assert.equal(older.hasBillFigures, false);
  assert.equal(older.taxable, 40);
});

test("bills on the same dates are cleared in the order they were recorded", () => {
  // The screen lists the newest first; the payment must still clear SBL-000001 first.
  const plan = planPayment(
    [
      bill({ id: "new", code: "SBL-000002", supplierBillNo: "45678654", dueDate: "2026-11-06", outstandingAmount: 45 }),
      bill({ id: "old", code: "SBL-000001", supplierBillNo: "GRN-000001", dueDate: "2026-11-06", outstandingAmount: 945 }),
    ],
    950,
  );
  assert.deepEqual(plan.allocations, [
    { billId: "old", billNo: "GRN-000001", amount: 945 },
    { billId: "new", billNo: "45678654", amount: 5 },
  ]);
});

test("a receipt that changed a batch says so; one that did not stays quiet", () => {
  assert.equal(describeBatchWarnings(null), null);
  assert.equal(describeBatchWarnings({}), null);
  assert.equal(describeBatchWarnings({ batchWarnings: [] }), null);
  assert.equal(describeBatchWarnings({ batchWarnings: ["Batch B-1 changed."] }), "Batch B-1 changed.");
  assert.equal(
    describeBatchWarnings({ batchWarnings: ["Batch B-1 changed.", "Batch B-2 changed."] }),
    "Batch B-1 changed. Batch B-2 changed.",
  );
});
