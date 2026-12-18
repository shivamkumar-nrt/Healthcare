import assert from "node:assert/strict";
import test from "node:test";

import {
  ageingFor,
  dueScheduleFor,
  financialYearStartIso,
  mergeSupplierOptions,
  statementSummary,
  suppliersFromAgeing,
  suppliersFromLedgers,
} from "./accountsPayables";
import type { AccountLedger, DueSchedule, PayablesAgeing, SupplierStatement } from "./api/accountsApi";

test("suppliers are merged from every source once each, by name", () => {
  const merged = mergeSupplierOptions(
    [{ id: "2", name: "sun pharma", code: "SUN" }],
    [
      { id: "1", name: "Cipla" },
      { id: "2", name: "Sun Pharma (ledger)" },
    ],
    [],
  );
  assert.deepEqual(merged.map((option) => option.id), ["1", "2"]);
  // The first source wins: the directory's name over a ledger's.
  assert.equal(merged[1].name, "sun pharma");
});

test("only supplier ledgers become supplier options", () => {
  const ledgers = [
    { id: "l1", name: "Cipla Ltd (Cr)", code: "SC-C", supplierId: "s1", supplierName: "Cipla Ltd" },
    { id: "l2", name: "Walk-in Debtors", code: null, supplierId: null, supplierName: null },
    { id: "l3", name: "Mankind", code: null, supplierId: "s3", supplierName: null },
  ] as AccountLedger[];
  assert.deepEqual(suppliersFromLedgers(ledgers), [
    { id: "s1", name: "Cipla Ltd", code: "SC-C" },
    { id: "s3", name: "Mankind", code: null },
  ]);
});

const ageing = {
  suppliers: [
    { supplierId: "s1", supplierName: "Cipla", outstanding: 500, buckets: [], oldestOverdueDays: 12 },
  ],
} as unknown as PayablesAgeing;

test("the ageing names suppliers, and finds one by id", () => {
  assert.deepEqual(suppliersFromAgeing(ageing), [{ id: "s1", name: "Cipla" }]);
  assert.equal(ageingFor(ageing, "s1")?.outstanding, 500);
  assert.equal(ageingFor(ageing, "nobody"), null);
  assert.equal(ageingFor(ageing, null), null);
});

test("payments and debit notes are counted apart on the statement", () => {
  const statement = {
    openingBalance: 1000,
    totalCredit: 5000,
    closingBalance: 3500,
    rows: [
      { kind: "Bill", credit: 5000, debit: 0 },
      { kind: "Payment", credit: 0, debit: "2000" },
      { kind: "Debit Note", credit: 0, debit: 300 },
      { kind: "Payment", credit: 0, debit: 200 },
    ],
  } as unknown as SupplierStatement;
  assert.deepEqual(statementSummary(statement), {
    opening: 1000,
    billed: 5000,
    paid: 2200,
    debitNotes: 300,
    closing: 3500,
  });
  assert.deepEqual(statementSummary(null), { opening: 0, billed: 0, paid: 0, debitNotes: 0, closing: 0 });
});

test("the clinic-wide due schedule narrows to one supplier with its own totals", () => {
  const schedule = {
    suppliers: [
      { supplierId: "a", dueWithinHorizon: 100, overdue: 40, availableCredit: 10, cashRequired: 90, bills: [] },
      { supplierId: "b", dueWithinHorizon: 300, overdue: 0, availableCredit: 0, cashRequired: 300, bills: [] },
    ],
    totals: { dueWithinHorizon: 400, overdue: 40, availableCredit: 10, cashRequired: 390 },
  } as unknown as DueSchedule;

  assert.deepEqual(dueScheduleFor(schedule, null).totals, schedule.totals);
  const one = dueScheduleFor(schedule, "b");
  assert.equal(one.suppliers.length, 1);
  assert.deepEqual(one.totals, { dueWithinHorizon: 300, overdue: 0, availableCredit: 0, cashRequired: 300 });
  assert.deepEqual(dueScheduleFor(null, "b").suppliers, []);
});

test("the financial year starts on 1 April, and January belongs to the year before", () => {
  assert.equal(financialYearStartIso("2026-09-24"), "2026-04-01");
  assert.equal(financialYearStartIso("2026-04-01"), "2026-04-01");
  assert.equal(financialYearStartIso("2027-03-31"), "2026-04-01");
  assert.equal(financialYearStartIso("2027-01-15"), "2026-04-01");
});
