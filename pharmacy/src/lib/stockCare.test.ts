import assert from "node:assert/strict";
import test from "node:test";

import {
  atRiskTotals,
  bucketCards,
  compareValues,
  customerTimeline,
  daysBetween,
  defaultWriteOffReason,
  dispenseLines,
  escapeHtml,
  filterRules,
  fileSlug,
  groupPickingRows,
  isExpiryBucket,
  lowStockLine,
  lowStockStatusFilter,
  mapWithLimit,
  medicineHistory,
  movementCards,
  movementRows,
  pickingSheetHtml,
  sortRows,
  substitutionProblem,
  toCsv,
  writeOffDecision,
  writeOffProblem,
  lowPharmacyNote,
  onOrderLabel,
} from "./stockCare";
import type { Medicine } from "./pharmacyApi";
import type { MovementItem, PickingSheetRow, SubstitutionRule } from "./api/stockCareApi";

// ---------------------------------------------------------------------------
// Expiry

test("bucket cards come in review order and zero-fill a bucket the API left out", () => {
  const cards = bucketCards([
    { bucket: "healthy", batchCount: 10, stockQty: 500, stockValue: 9000 },
    { bucket: "expired", batchCount: 2, stockQty: 48, stockValue: 1200.5 },
  ]);
  assert.deepEqual(
    cards.map((card) => card.key),
    ["expired", "within30", "within60", "within90", "within180", "healthy"],
  );
  assert.equal(cards[0].batchCount, 2);
  assert.equal(cards[1].batchCount, 0);
  assert.equal(cards[5].stockValue, 9000);
});

test("value at risk is every bucket but healthy", () => {
  const cards = bucketCards([
    { bucket: "expired", batchCount: 1, stockQty: 5, stockValue: 10.1 },
    { bucket: "within30", batchCount: 2, stockQty: 6, stockValue: 20.2 },
    { bucket: "within180", batchCount: 3, stockQty: 7, stockValue: 30.3 },
    { bucket: "healthy", batchCount: 99, stockQty: 999, stockValue: 9999 },
  ]);
  assert.deepEqual(atRiskTotals(cards), { batchCount: 6, stockQty: 18, stockValue: 60.6 });
});

test("cost fields absent: bucket values are unknown, not zero, and the at-risk value is unknown", () => {
  const cards = bucketCards([
    { bucket: "expired", batchCount: 1, stockQty: 5 },
    { bucket: "within30", batchCount: 2, stockQty: 6 },
    { bucket: "healthy", batchCount: 99, stockQty: 999 },
  ]);
  assert.ok(cards.every((card) => card.stockValue === undefined), "zero-filled buckets are unknown too");
  assert.equal(cards[1].stockQty, 6);
  assert.deepEqual(atRiskTotals(cards), { batchCount: 3, stockQty: 11, stockValue: undefined });
});

test("only the API's bucket keys are buckets", () => {
  assert.equal(isExpiryBucket("within90"), true);
  assert.equal(isExpiryBucket("within120"), false);
  assert.equal(isExpiryBucket(null), false);
});

test("an expired batch opens its write-off as Expired, anything else as Damaged", () => {
  assert.equal(defaultWriteOffReason({ bucket: "expired", daysToExpiry: -3 }), "Expired");
  assert.equal(defaultWriteOffReason({ bucket: "within30", daysToExpiry: 0 }), "Expired");
  assert.equal(defaultWriteOffReason({ bucket: "within30", daysToExpiry: 12 }), "Damaged");
});

test("a write-off request is whole units, within the batch, with a reason", () => {
  const base = { quantity: 2, available: 5, reason: "Expired", notes: "" };
  assert.equal(writeOffProblem(base), null);
  assert.match(writeOffProblem({ ...base, quantity: 0 }) ?? "", /at least one/);
  assert.match(writeOffProblem({ ...base, quantity: 1.5 }) ?? "", /whole unit/);
  assert.match(writeOffProblem({ ...base, quantity: 6 }) ?? "", /Only 5/);
  assert.match(writeOffProblem({ ...base, reason: "" }) ?? "", /reason/);
  assert.match(writeOffProblem({ ...base, reason: "Other" }) ?? "", /notes/);
  assert.equal(writeOffProblem({ ...base, reason: "Other", notes: "Rodent damage" }), null);
});

const pickRow = (overrides: Partial<PickingSheetRow>): PickingSheetRow => ({
  id: "b1",
  medicineId: "m1",
  medicineName: "Cetirizine",
  medicineCode: "MED-1",
  strength: "10mg",
  category: null,
  batchNo: "B1",
  expiryDate: "2026-10-01",
  daysToExpiry: 7,
  bucket: "within30",
  status: "Active",
  stockQty: 10,
  stockValue: 50,
  mrp: 10,
  storageFullCode: "R1-S1",
  storageName: "Rack 1 shelf 1",
  isRefrigerated: false,
  ...overrides,
});

test("picking rows group per shelf in walking order, unplaced last", () => {
  const groups = groupPickingRows([
    pickRow({ id: "a", storageFullCode: "R1-S1" }),
    pickRow({ id: "x", storageFullCode: null, storageName: null }),
    pickRow({ id: "b", storageFullCode: "R1-S1" }),
    pickRow({ id: "c", storageFullCode: "R2-S1", isRefrigerated: true }),
  ]);
  assert.deepEqual(
    groups.map((group) => [group.location, group.rows.map((row) => row.id)]),
    [
      ["R1-S1", ["a", "b"]],
      ["R2-S1", ["c"]],
      [null, ["x"]],
    ],
  );
  assert.equal(groups[1].isRefrigerated, true);
});

test("the printable sheet escapes what staff typed", () => {
  const html = pickingSheetHtml({
    title: "Expiry picking sheet",
    scopeLabel: "Main <counter>",
    withinDays: 90,
    generatedAt: "24 Sep 2026",
    groups: groupPickingRows([pickRow({ medicineName: "<script>alert(1)</script>", salesUnitLabel: "Tablet" })]),
    formatExpiry: (value) => value,
  });
  assert.ok(!html.includes("<script>alert"));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("Main &lt;counter&gt;"));
  assert.ok(html.includes("1 lines"));
  // On hand says what it counts.
  assert.ok(html.includes('<td class="num">10 tablets</td>'));
  assert.equal(escapeHtml(`"a" & 'b'`), "&quot;a&quot; &amp; &#39;b&#39;");
});

// ---------------------------------------------------------------------------
// Low stock

const medicine = (overrides: Partial<Medicine>): Medicine =>
  ({
    id: "m1",
    code: "MED-1",
    name: "Cetirizine",
    stockQty: 3,
    totalStockQty: 8,
    reorderLevel: 20,
    minStockLevel: 10,
    status: "Low Stock",
    ...overrides,
  }) as Medicine;

test("the low-stock filter is the two statuses, or one of them", () => {
  assert.deepEqual(lowStockStatusFilter("all"), { "filter.status": "$in:Out of Stock,Low Stock" });
  assert.deepEqual(lowStockStatusFilter("Low Stock"), { "filter.status": "$eq:Low Stock" });
});

test("shortfall is to the reorder level, else the minimum, on the shelf in view", () => {
  const atCounter = lowStockLine(medicine({}), { atCounter: true });
  assert.equal(atCounter.onHand, 3);
  assert.equal(atCounter.level, 20);
  assert.equal(atCounter.shortBy, 17);
  assert.equal(atCounter.suggestedQty, null);

  const everywhere = lowStockLine(medicine({ reorderLevel: 0 }), {
    atCounter: false,
    suggestion: { suggestedQty: 40 },
  });
  assert.equal(everywhere.onHand, 8);
  assert.equal(everywhere.level, 10);
  assert.equal(everywhere.shortBy, 2);
  assert.equal(everywhere.suggestedQty, 40);

  const negative = lowStockLine(medicine({ stockQty: -2, reorderLevel: 5 }), { atCounter: true });
  assert.equal(negative.onHand, 0);
  assert.equal(negative.shortBy, 5);
});

// ---------------------------------------------------------------------------
// Movement

const moving = (overrides: Partial<MovementItem>): MovementItem => ({
  medicineId: "m",
  medicineName: "Item",
  soldQty: 0,
  dailyVelocity: 0,
  daysOfCover: null,
  onHandQty: 10,
  stockValue: 100,
  movement: "slow",
  daysSinceLastSale: null,
  ...overrides,
});

test("movement cards lead with the dead classes and zero-fill", () => {
  const cards = movementCards([{ movement: "fast", count: 4, stockValue: 400 }]);
  assert.deepEqual(
    cards.map((card) => card.movement),
    ["non-moving", "never-sold", "slow", "medium", "fast"],
  );
  assert.equal(cards[4].count, 4);
  assert.equal(cards[0].count, 0);
});

test("cost fields absent: movement cards keep counts and leave the value unknown", () => {
  const cards = movementCards([
    { movement: "fast", count: 4 },
    { movement: "non-moving", count: 2 },
  ]);
  assert.equal(cards[0].count, 2);
  assert.equal(cards[4].count, 4);
  assert.ok(cards.every((card) => card.stockValue === undefined));
  assert.equal(movementCards([{ movement: "fast", count: 4, stockValue: 400 }])[4].stockValue, 400);
});

test("cost fields absent: sorting by a missing value keeps those rows last, never NaN-ordered", () => {
  const rows: Array<{ id: string; stockValue?: number }> = [{ id: "a" }, { id: "b", stockValue: 1 }, { id: "c" }, { id: "d", stockValue: 3 }];
  assert.deepEqual(sortRows(rows, (row) => row.stockValue, "DESC").map((row) => row.id), ["d", "b", "a", "c"]);
  assert.deepEqual(sortRows(rows, (row) => row.stockValue, "ASC").map((row) => row.id), ["b", "d", "a", "c"]);
});

test("dead stock is non-moving plus never-sold, with stock on hand unless asked", () => {
  const items = [
    moving({ medicineId: "a", movement: "non-moving" }),
    moving({ medicineId: "b", movement: "never-sold" }),
    moving({ medicineId: "c", movement: "never-sold", onHandQty: 0 }),
    moving({ medicineId: "d", movement: "slow" }),
    moving({ medicineId: "e", movement: "fast" }),
  ];
  assert.deepEqual(movementRows(items, "dead").map((row) => row.medicineId), ["a", "b"]);
  assert.deepEqual(
    movementRows(items, "dead", { includeEmpty: true }).map((row) => row.medicineId),
    ["a", "b", "c"],
  );
  assert.deepEqual(movementRows(items, "slow").map((row) => row.medicineId), ["d"]);
  assert.equal(movementRows(items, "all").length, 4);
});

// ---------------------------------------------------------------------------
// Sorting

test("sorting puts missing values last in both directions", () => {
  const rows = [{ v: 2 }, { v: null }, { v: 10 }, { v: 1 }];
  assert.deepEqual(sortRows(rows, (row) => row.v, "ASC").map((row) => row.v), [1, 2, 10, null]);
  assert.deepEqual(sortRows(rows, (row) => row.v, "DESC").map((row) => row.v), [10, 2, 1, null]);
  assert.ok(compareValues("apple", "Banana", "ASC") < 0);
});

// ---------------------------------------------------------------------------
// Customer history

test("days between calendar days ignores the time of day", () => {
  assert.equal(daysBetween("2026-09-01", "2026-09-24"), 23);
  assert.equal(daysBetween("2026-09-24", "2026-09-20"), -4);
  assert.equal(daysBetween(null, "2026-09-24"), null);
});

test("the timeline merges every panel newest first, undated last", () => {
  const events = customerTimeline({
    bills: [
      { saleId: "s1", invoiceNumber: "INV-1", invoiceDate: "2026-09-01", itemCount: 2, totalAmount: 500, dueAmount: 100, paymentStatus: "Partial" },
    ],
    returns: [{ id: "r1", noteNumber: "CN-1", noteDate: "2026-09-10", totalAmount: 50, reason: null }],
    payments: [{ id: "p1", method: "UPI", amount: 400, entryType: null, collectedOn: null, createdAt: "2026-09-01T10:00:00.000Z" }],
    refills: [{ id: "f1", medicineName: "Cetirizine", runOutDate: "2026-09-20", status: "Lapsed" }],
    deliveries: [{ id: "d1", code: "DL-1", status: "Pending", scheduledFor: null, courier: null }],
  });
  assert.deepEqual(
    events.map((event) => event.kind),
    ["Refill", "Return", "Purchase", "Payment", "Delivery"],
  );
  assert.equal(events[2].tone, "warning");
  assert.equal(events[2].detail, "2 lines · Partial");
  assert.equal(events[0].tone, "danger");
  assert.equal(events[4].date, null);
});

// ---------------------------------------------------------------------------
// Patient medicines

test("the due hint comes from the refill on file, else from the last purchase", () => {
  const rows = medicineHistory(
    {
      medicines: [
        { medicineId: "a", medicineName: "Cetirizine", totalQty: 30, timesBought: 3, lastBoughtOn: "2026-09-01" },
        { medicineId: "b", medicineName: "Isotretinoin", totalQty: 60, timesBought: 2, lastBoughtOn: "2026-08-01" },
        { medicineId: "c", medicineName: "Sunscreen", totalQty: 1, timesBought: 1, lastBoughtOn: "2026-09-24" },
        { medicineId: "d", medicineName: "Tacrolimus", totalQty: 1, timesBought: 1, lastBoughtOn: "2026-06-24" },
        { medicineId: "e", medicineName: "Minoxidil", totalQty: 1, timesBought: 1, lastBoughtOn: null },
      ],
      refills: [
        { medicineName: "cetirizine", runOutDate: "2026-09-27", status: "Awaiting reply" },
        { medicineName: "Cetirizine", runOutDate: "2026-01-01", status: "Lapsed" },
        { medicineName: "Isotretinoin", runOutDate: "2026-09-20", status: "Awaiting reply" },
        { medicineName: "Tacrolimus", runOutDate: "2026-09-01", status: "Confirmed" },
      ],
    },
    "2026-09-24",
  );
  assert.deepEqual(
    rows.map((row) => [row.medicineName, row.hint.label, row.hint.tone]),
    [
      ["Cetirizine", "Due in 3d", "warning"],
      ["Isotretinoin", "Overdue 4d", "danger"],
      ["Sunscreen", "Bought today", "muted"],
      ["Tacrolimus", "Refill confirmed", "success"],
      ["Minoxidil", "—", "muted"],
    ],
  );
  assert.equal(rows[0].runOutOn, "2026-09-27");
  assert.equal(rows[1].daysSinceLast, 54);
});

test("dispense lines flatten bills newest first and keep returns", () => {
  const lines = dispenseLines([
    {
      id: "s1",
      code: "POS-1",
      invoiceNumber: null,
      invoiceDate: "2026-08-01",
      createdAt: "2026-08-01T09:00:00.000Z",
      items: [
        { id: "i1", medicineId: "a", medicineCode: "A", medicineName: "Cetirizine", strength: null, batchNo: "B1", expiryDate: "2027-01-31", qty: 10, unitPrice: 2, totalAmount: 20, returnedQty: 2 },
      ],
    },
    {
      id: "s2",
      code: "POS-2",
      invoiceNumber: "INV-2",
      invoiceDate: "2026-09-01",
      createdAt: "2026-09-01T09:00:00.000Z",
      items: [
        { id: "i2", medicineId: "b", medicineCode: "B", medicineName: "Isotretinoin", strength: "20mg", batchNo: null, expiryDate: null, qty: 30, unitPrice: 5, totalAmount: 150 },
      ],
    },
  ]);
  assert.deepEqual(
    lines.map((line) => [line.invoice, line.medicineName, line.qty, line.returnedQty]),
    [
      ["INV-2", "Isotretinoin", 30, 0],
      ["POS-1", "Cetirizine", 10, 2],
    ],
  );
});

test("bills are read a few at a time, in order, and a failed one costs only itself", async () => {
  let inFlight = 0;
  let peak = 0;
  const results = await mapWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (value) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5 * (8 - value)));
    inFlight -= 1;
    if (value === 4) throw new Error("gone");
    return value * 10;
  });
  assert.deepEqual(results, [10, 20, 30, null, 50, 60, 70]);
  assert.equal(peak, 3);
  assert.deepEqual(await mapWithLimit([], 3, async () => 1), []);
});

test("CSV cells are quoted, escaped, and never run as formulas", () => {
  const csv = toCsv(["Name", "Qty"], [
    ['Crocin "650"', 10],
    ["=HYPERLINK(1)", -5],
    [null, "+91 98"],
  ]);
  assert.equal(
    csv,
    ['"Name","Qty"', '"Crocin ""650""","10"', `"'=HYPERLINK(1)","-5"`, `"","'+91 98"`].join("\r\n"),
  );
  assert.equal(fileSlug("Asha K. (OPD-12)"), "asha-k-opd-12");
  assert.equal(fileSlug("!!!"), "patient");
});

// ---------------------------------------------------------------------------
// Substitutes

const rule = (overrides: Partial<SubstitutionRule>): SubstitutionRule => ({
  id: "r1",
  prescribedMedicineId: "a",
  substituteMedicineId: "b",
  prescribedMedicine: { id: "a", code: "MED-A", name: "Allegra", strength: "120mg" },
  substituteMedicine: { id: "b", code: "MED-B", name: "Fexofenadine", strength: "120mg" },
  approvedByUserId: "u1",
  approvedByName: "Dr Rao",
  approvedAt: "2026-09-01T00:00:00.000Z",
  isBidirectional: false,
  isActive: true,
  notes: null,
  ...overrides,
});

test("rule search covers both medicines and the approver", () => {
  const rules = [rule({}), rule({ id: "r2", approvedByName: "Dr Iyer", substituteMedicine: null })];
  assert.equal(filterRules(rules, "fexo").length, 1);
  assert.equal(filterRules(rules, "iyer")[0].id, "r2");
  assert.equal(filterRules(rules, "  ").length, 2);
  assert.equal(filterRules(rules, "med-a").length, 2);
});

test("a rule needs two different medicines", () => {
  assert.match(substitutionProblem({ prescribedMedicineId: null, substituteMedicineId: "b" }) ?? "", /prescribed/);
  assert.match(substitutionProblem({ prescribedMedicineId: "a", substituteMedicineId: null }) ?? "", /substitute/);
  assert.match(substitutionProblem({ prescribedMedicineId: "a", substituteMedicineId: "a" }) ?? "", /itself/);
  assert.equal(substitutionProblem({ prescribedMedicineId: "a", substituteMedicineId: "b" }), null);
});

test("the On order column reads the report's map, in packs", () => {
  const row = { medicineId: "m-1", purchaseUnitLabel: "Strip" };
  assert.equal(onOrderLabel({ "m-1": 3 }, row), "3 strips");
  assert.equal(onOrderLabel({ "m-2": 3 }, row), "—");
  assert.equal(onOrderLabel(undefined, row), "—");
  const packed = { ...row, unitsPerPurchaseUnit: 10, salesUnitLabel: "Tablet" };
  assert.equal(onOrderLabel({ "m-1": 3 }, packed), "3 strips");
  assert.equal(onOrderLabel({ "m-1": 2.5 }, packed), "2 strips + 5 tablets");
});

test("a row says which pharmacies put it on the list", () => {
  assert.equal(lowPharmacyNote({}), null);
  assert.equal(lowPharmacyNote({ pharmacies: [] }), null);
  assert.equal(
    lowPharmacyNote({
      salesUnitLabel: "Tablet",
      pharmacies: [
        { pharmacyName: "Annexe", onHandQty: 10, triggerLevel: 50 },
        { pharmacyName: "Main", onHandQty: 0, triggerLevel: 20 },
      ],
    }),
    "Low at Annexe (10 tablets of 50 tablets), Main (0 tablets of 20 tablets)",
  );
});

// QA 9: a rejection sets no `approvedAt`, so the Expiry page's Decided column
// keyed on it showed a dash and the reason never appeared.
test("a rejected write-off says who refused it and why", () => {
  const decision = writeOffDecision({
    status: "Rejected",
    approvedByName: "XML Director",
    approvedAt: null,
    rejectionReason: "Photo missing",
    updatedAt: "2026-10-31T08:20:00.000Z",
  });
  assert.deepEqual(decision, {
    by: "XML Director",
    at: "2026-10-31T08:20:00.000Z",
    reason: "Photo missing",
  });
});

test("a rejection from before the name was kept still shows its reason", () => {
  const decision = writeOffDecision({
    status: "Rejected",
    approvedByName: null,
    approvedAt: null,
    rejectionReason: "Photo missing",
    updatedAt: "2026-10-31T08:20:00.000Z",
  });
  assert.equal(decision?.reason, "Photo missing");
  assert.equal(decision?.by, null);
});

test("an approved write-off keeps its own date and a pending one has no decision", () => {
  assert.deepEqual(
    writeOffDecision({
      status: "Approved",
      approvedByName: "XML Director",
      approvedAt: "2026-10-30T08:20:00.000Z",
      rejectionReason: null,
      updatedAt: "2026-10-31T08:20:00.000Z",
    }),
    { by: "XML Director", at: "2026-10-30T08:20:00.000Z", reason: null },
  );
  assert.equal(
    writeOffDecision({
      status: "Pending",
      approvedByName: null,
      approvedAt: null,
      rejectionReason: null,
      updatedAt: "2026-10-31T08:20:00.000Z",
    }),
    null,
  );
});
