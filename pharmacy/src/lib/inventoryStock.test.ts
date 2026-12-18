import assert from "node:assert/strict";
import test from "node:test";

import {
  decodeLocation,
  encodeLocation,
  fefoOverrideText,
  ledgerCsv,
  ledgerQuery,
  movementTypeLabel,
  wentBelowStock,
  movementTotalsByType,
  runningLedger,
  sortRows,
  summariseStockByLocation,
  toCsv,
} from "./inventoryStock";
import type { LedgerMovement, StockBalanceRow } from "./inventoryStock";

function balance(patch: Partial<StockBalanceRow>): StockBalanceRow {
  return {
    id: "b",
    medicineId: "m1",
    medicineName: "Item",
    medicineCode: "MED-1",
    locationType: "pharmacy",
    warehouseId: null,
    warehouseName: null,
    pharmacyId: "c1",
    pharmacyName: "Counter 1",
    locationLabel: "Counter 1",
    stockQty: 0,
    lastMovementAt: null,
    lastMovementType: null,
    lastMovementCode: null,
    ...patch,
  };
}

function movement(patch: Partial<LedgerMovement>): LedgerMovement {
  return {
    id: "t",
    code: "STK-1",
    type: "Stock In",
    quantity: 0,
    previousStock: 0,
    newStock: 0,
    batchNo: null,
    pharmacyName: null,
    warehouseName: null,
    referenceType: null,
    referenceCode: null,
    reason: null,
    transactionDate: "2026-09-01T10:00:00.000Z",
    medicineId: "m1",
    medicineName: "Item",
    batchId: null,
    pharmacyId: null,
    warehouseId: null,
    unitPrice: null,
    amount: null,
    referenceId: null,
    notes: null,
    fefoOverrideReason: null,
    ...patch,
  };
}

test("stock by location sums units and counts distinct items with stock", () => {
  const result = summariseStockByLocation([
    balance({ medicineId: "m1", stockQty: 10, lastMovementAt: "2026-09-01" }),
    // A second batch of the same item is still one item.
    balance({ medicineId: "m1", stockQty: 5, lastMovementAt: "2026-09-03" }),
    balance({ medicineId: "m2", stockQty: 0 }),
    balance({
      locationType: "warehouse",
      pharmacyId: null,
      warehouseId: "w1",
      locationLabel: "Main store",
      medicineId: "m2",
      stockQty: 40,
    }),
  ]);

  assert.equal(result.length, 2);
  assert.equal(result[0].label, "Main store", "largest holding first");
  const counter = result[1];
  assert.equal(counter.stockQty, 15);
  assert.equal(counter.itemCount, 1, "an item at zero is not an item in stock");
  assert.equal(counter.batchCount, 2, "two batches with stock; the empty one is not counted");
  assert.equal(counter.lastMovementAt, "2026-09-03");
  assert.equal(counter.locationId, "c1");
});

test("another branch's counters are left out, warehouses kept", () => {
  const rows = [
    balance({ pharmacyId: "c1", locationLabel: "Here", stockQty: 1 }),
    balance({ pharmacyId: "c9", locationLabel: "Elsewhere", stockQty: 1 }),
    balance({ locationType: "warehouse", pharmacyId: null, warehouseId: "w1", locationLabel: "Store", stockQty: 1 }),
  ];
  const labels = summariseStockByLocation(rows, ["c1"]).map((row) => row.label).sort();
  assert.deepEqual(labels, ["Here", "Store"]);
  // No counters known (a clinic without them): nothing is dropped.
  assert.equal(summariseStockByLocation(rows, []).length, 3);
});

test("location select values round-trip and reject junk", () => {
  assert.equal(encodeLocation({ type: "warehouse", id: "w1" }), "warehouse:w1");
  assert.equal(encodeLocation(null), "");
  assert.deepEqual(decodeLocation("pharmacy:c1"), { type: "pharmacy", id: "c1" });
  assert.equal(decodeLocation("department:d1"), null);
  assert.equal(decodeLocation(""), null);
});

test("ledger filters use nestjs-paginate's filter form", () => {
  assert.deepEqual(
    ledgerQuery({
      medicineId: "m1",
      types: ["Adjustment"],
      dateFrom: "2026-09-01",
      dateTo: "2026-09-24",
      location: { type: "pharmacy", id: "c1" },
      search: "  STK-9 ",
    }),
    {
      "filter.medicineId": "$eq:m1",
      "filter.type": "$eq:Adjustment",
      // The end day is included in full, not cut at its midnight.
      "filter.transactionDate": ["$gte:2026-09-01", "$lte:2026-09-24 23:59:59.999"],
      "filter.pharmacyId": "$eq:c1",
      search: "STK-9",
    },
  );
});

test("several types become $in, one date stays a single filter, empty filters add nothing", () => {
  assert.deepEqual(ledgerQuery({ types: ["Adjustment", "Write Off"], dateTo: "2026-09-24" }), {
    "filter.type": "$in:Adjustment,Write Off",
    "filter.transactionDate": "$lte:2026-09-24 23:59:59.999",
  });
  assert.deepEqual(ledgerQuery({ location: { type: "warehouse", id: "w1" } }), {
    "filter.warehouseId": "$eq:w1",
    // Not the movements of the pharmacies the godown feeds.
    "filter.pharmacyId": "$null",
  });
  assert.deepEqual(ledgerQuery({ types: [], search: "   " }), {});
});

test("the running view reads oldest first and nets ins against outs", () => {
  // Newest first, as the API sends them.
  const rows = [
    movement({ id: "c", previousStock: 12, newStock: 9, transactionDate: "2026-09-03T00:00:00Z" }),
    movement({ id: "b", previousStock: 10, newStock: 12, transactionDate: "2026-09-02T00:00:00Z" }),
    movement({ id: "a", previousStock: 0, newStock: 10, transactionDate: "2026-09-01T00:00:00Z" }),
  ];
  const result = runningLedger(rows);
  assert.deepEqual(
    result.lines.map((line) => [line.row.id, line.delta, line.runningNet]),
    [
      ["a", 10, 10],
      ["b", 2, 12],
      ["c", -3, 9],
    ],
  );
  assert.equal(result.inQty, 12);
  assert.equal(result.outQty, 3);
  assert.equal(result.net, 9);
});

test("movements in the same instant keep the order they were written", () => {
  const rows = [
    movement({ id: "second", previousStock: 5, newStock: 4, transactionDate: "2026-09-01T00:00:00Z" }),
    movement({ id: "first", previousStock: 0, newStock: 5, transactionDate: "2026-09-01T00:00:00Z" }),
  ];
  assert.deepEqual(
    runningLedger(rows).lines.map((line) => line.row.id),
    ["first", "second"],
  );
});

test("movement totals by type split ins from outs", () => {
  const totals = movementTotalsByType([
    movement({ type: "Adjustment", previousStock: 5, newStock: 7 }),
    movement({ type: "Adjustment", previousStock: 7, newStock: 4 }),
    movement({ type: "Dispensed", previousStock: 4, newStock: 3 }),
  ]);
  assert.deepEqual(totals, [
    { type: "Adjustment", count: 2, inQty: 2, outQty: 3 },
    { type: "Dispensed", count: 1, inQty: 0, outQty: 1 },
  ]);
});

test("CSV quotes what needs quoting and nothing else", () => {
  assert.equal(
    toCsv(["a", "b"], [["plain", 'say "hi", ok'], [null, 3]]),
    'a,b\r\nplain,"say ""hi"", ok"\r\n,3',
  );
});

test("the ledger export drops the cost columns without the costs permission", () => {
  const rows = [movement({ unitPrice: 12.5, amount: 125, previousStock: 0, newStock: 10 })];
  const withCosts = ledgerCsv(rows, { includeCosts: true });
  const without = ledgerCsv(rows, { includeCosts: false });
  assert.match(withCosts.split("\r\n")[0], /Unit cost,Amount/);
  assert.match(withCosts, /12\.5,125/);
  assert.doesNotMatch(without, /Unit cost|12\.5|125/);
});

test("cost fields absent: the ledger export neither crashes nor prints undefined", () => {
  const { unitPrice: _unitPrice, amount: _amount, ...rest } = movement({ code: "STK-9", previousStock: 0, newStock: 10 });
  void _unitPrice;
  void _amount;
  const rows: LedgerMovement[] = [rest];
  const without = ledgerCsv(rows, { includeCosts: false });
  assert.doesNotMatch(without, /Unit cost|Amount|undefined|NaN/);
  assert.equal(without.split("\r\n")[0].split(",").length, without.split("\r\n")[1].split(",").length);
  // Even if a stale grant asked for the columns, the cells stay blank.
  const withCosts = ledgerCsv(rows, { includeCosts: true });
  assert.doesNotMatch(withCosts, /undefined|NaN/);
  assert.equal(withCosts.split("\r\n")[0].split(",").length, withCosts.split("\r\n")[1].split(",").length);
});

test("sortRows puts blanks last either way and compares numbers as numbers", () => {
  const rows = [{ v: 10 }, { v: null }, { v: 9 }, { v: 100 }];
  assert.deepEqual(sortRows(rows, (row) => row.v, "ASC").map((row) => row.v), [9, 10, 100, null]);
  assert.deepEqual(sortRows(rows, (row) => row.v, "DESC").map((row) => row.v), [100, 10, 9, null]);
  const names = [{ n: "item 10" }, { n: "Item 2" }];
  assert.deepEqual(sortRows(names, (row) => row.n, "ASC").map((row) => row.n), ["Item 2", "item 10"]);
});

test("stock by location values stock at purchase price, and leaves value out without costs", () => {
  const [withCost] = summariseStockByLocation([
    balance({ medicineId: "m1", stockQty: 10, purchasePrice: 2 }),
    balance({ medicineId: "m2", stockQty: 3, purchasePrice: 5 }),
  ]);
  assert.equal(withCost.stockValue, 35);
  const [noCost] = summariseStockByLocation([balance({ medicineId: "m1", stockQty: 10 })]);
  assert.equal(noCost.stockValue, undefined);
});

test("the ledger export names who recorded each movement and any FEFO override", () => {
  const rows = [
    movement({ code: "STK-1", createdByName: "Asha Verma" }),
    movement({
      code: "STK-2",
      createdByName: "Ravi K",
      fefoOverrideReason: "Customer request",
      fefoOverrideNote: "Wanted the larger strip",
    }),
  ];
  const [header, first, second] = ledgerCsv(rows, { includeCosts: false }).split("\r\n");
  assert.match(header, /Reason,Recorded by,FEFO override$/);
  assert.match(first, /,Asha Verma,$/);
  assert.match(second, /,Ravi K,Customer request · Wanted the larger strip · by Ravi K$/);
});

test("a FEFO pick has no override text; a bare reason prints alone", () => {
  assert.equal(fefoOverrideText(movement({ createdByName: "Asha" })), "");
  assert.equal(fefoOverrideText(movement({ fefoOverrideReason: "Damaged pack", fefoOverrideNote: " " })), "Damaged pack");
});

test("a sale that took a batch below zero is marked and can be filtered", () => {
  assert.equal(wentBelowStock({ previousStock: 1, newStock: -2 }), true);
  assert.equal(wentBelowStock({ previousStock: 0, newStock: -1 }), true);
  // Already negative before: this movement did not cross zero.
  assert.equal(wentBelowStock({ previousStock: -2, newStock: -3 }), false);
  assert.equal(wentBelowStock({ previousStock: 5, newStock: 0 }), false);
  assert.equal(movementTypeLabel({ type: "Dispensed", previousStock: 1, newStock: -2 }), "Dispensed · below stock");
  assert.equal(movementTypeLabel({ type: "Dispensed", previousStock: 9, newStock: 8 }), "Dispensed");
  assert.deepEqual(ledgerQuery({ belowStock: true }), {
    "filter.previousStock": "$gte:0",
    "filter.newStock": "$lt:0",
  });
});

test("an item's purchases, sales or returns are its ledger narrowed by what the movement was for", () => {
  assert.deepEqual(ledgerQuery({ medicineId: "m1", types: ["Stock In"], referenceTypes: ["Purchase Order", "Manual"] }), {
    "filter.medicineId": "$eq:m1",
    "filter.type": "$eq:Stock In",
    "filter.referenceType": "$in:Purchase Order,Manual",
  });
  assert.deepEqual(ledgerQuery({ referenceTypes: ["Purchase Return"] }), { "filter.referenceType": "$eq:Purchase Return" });
});
