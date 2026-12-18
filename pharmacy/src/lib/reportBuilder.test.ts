import assert from "node:assert/strict";
import test from "node:test";

import type { ReportDatasetDef } from "./api/reportBuilderApi";
import {
  describeRunReason,
  describeSchedule,
  draftToSpec,
  emptyDraft,
  parseFilter,
  parseRecipients,
  rangeDays,
  sortOptions,
  specToDraft,
  type BuilderDraft,
} from "./reportBuilder";

/**
 * The builder screen's draft -> spec step. The server re-validates all of it;
 * these pin the friendly messages and that the spec sent is the one the API
 * contract expects.
 */

const dataset: ReportDatasetDef = {
  key: "sales_lines",
  label: "Sales - bill lines",
  description: "",
  branchScoped: true,
  dateFieldLabel: "Bill date",
  fields: [
    { key: "bill_date", label: "Bill date", type: "date", groupable: true, aggregates: ["min", "max"], filterOps: ["eq", "gte", "lte", "between"] },
    { key: "medicine_name", label: "Medicine", type: "string", groupable: true, aggregates: ["countDistinct"], filterOps: ["eq", "in", "contains", "isNull"] },
    { key: "payment_method", label: "Payment method", type: "enum", enumValues: ["Cash", "Card", "UPI"], groupable: true, aggregates: ["countDistinct"], filterOps: ["eq", "in"] },
    { key: "total_amount", label: "Line total", type: "number", groupable: false, aggregates: ["sum", "avg"], filterOps: ["gt", "between"] },
  ],
};

const limits = { maxRangeDays: 366 };

function draft(patch: Partial<BuilderDraft> = {}): BuilderDraft {
  return { ...emptyDraft("sales_lines", "2026-09-01", "2026-09-23"), ...patch };
}

const filter = (patch: Record<string, unknown>) => ({
  id: "f",
  field: "total_amount",
  op: "gt" as const,
  value: "",
  value2: "",
  values: [] as string[],
  ...patch,
});

test("a detail report becomes columns, dates and the row limit", () => {
  const result = draftToSpec(draft({ columns: ["bill_date", "total_amount"], sortKey: "total_amount" }), dataset, limits);
  assert.equal(result.ok, true);
  assert.deepEqual(result.ok && result.value, {
    dataset: "sales_lines",
    columns: ["bill_date", "total_amount"],
    dateFrom: "2026-09-01",
    dateTo: "2026-09-23",
    limit: 200,
    sort: [{ field: "total_amount", dir: "desc" }],
  });
});

test("a grouped report sends group-by and totals, and sorts by an aggregate alias", () => {
  const result = draftToSpec(
    draft({
      mode: "grouped",
      columns: ["bill_date"],
      groupBy: ["medicine_name"],
      aggregates: [{ field: "total_amount", fn: "sum" }],
      sortKey: "sum__total_amount",
      branchId: "b1",
    }),
    dataset,
    limits,
  );
  assert.equal(result.ok, true);
  const spec = result.ok ? result.value : null;
  assert.deepEqual(spec?.columns, []);
  assert.deepEqual(spec?.groupBy, ["medicine_name"]);
  assert.deepEqual(spec?.sort, [{ aggAlias: "sum__total_amount", dir: "desc" }]);
  assert.equal(spec?.branchId, "b1");
});

test("refuses an empty report, a reversed range and one over the limit", () => {
  assert.equal(draftToSpec(draft(), dataset, limits).ok, false);
  assert.equal(draftToSpec(draft({ columns: ["bill_date"], dateFrom: "2026-09-24" }), dataset, limits).ok, false);
  assert.equal(
    draftToSpec(draft({ columns: ["bill_date"], dateFrom: "2025-01-01", dateTo: "2026-01-02" }), dataset, limits).ok,
    false,
  );
  assert.equal(rangeDays("2025-01-01", "2026-01-01"), 366);
});

test("parses filter values by field type", () => {
  const byKey = (key: string) => dataset.fields.find((field) => field.key === key);
  assert.deepEqual(parseFilter(byKey("total_amount"), filter({ value: "100" })), {
    ok: true,
    value: { field: "total_amount", op: "gt", value: 100 },
  });
  assert.equal(parseFilter(byKey("total_amount"), filter({ value: "ten" })).ok, false);
  assert.deepEqual(parseFilter(byKey("total_amount"), filter({ op: "between", value: "1", value2: "5" })), {
    ok: true,
    value: { field: "total_amount", op: "between", value: [1, 5] },
  });
  assert.equal(parseFilter(byKey("total_amount"), filter({ op: "between", value: "9", value2: "5" })).ok, false);
  assert.deepEqual(
    parseFilter(byKey("payment_method"), filter({ field: "payment_method", op: "in", values: ["Cash", "UPI"] })),
    { ok: true, value: { field: "payment_method", op: "in", value: ["Cash", "UPI"] } },
  );
  assert.equal(parseFilter(byKey("payment_method"), filter({ field: "payment_method", op: "eq", value: "Barter" })).ok, false);
  assert.deepEqual(
    parseFilter(byKey("medicine_name"), filter({ field: "medicine_name", op: "in", value: "Crocin, Dolo" })),
    { ok: true, value: { field: "medicine_name", op: "in", value: ["Crocin", "Dolo"] } },
  );
  assert.deepEqual(parseFilter(byKey("medicine_name"), filter({ field: "medicine_name", op: "isNull" })), {
    ok: true,
    value: { field: "medicine_name", op: "isNull" },
  });
  // An operator the field does not offer is caught before it is sent.
  assert.equal(parseFilter(byKey("medicine_name"), filter({ field: "medicine_name", op: "gt", value: "x" })).ok, false);
});

test("sort options follow the layout", () => {
  assert.deepEqual(
    sortOptions(draft({ columns: ["bill_date"] }), dataset).map((option) => option.key),
    ["bill_date"],
  );
  assert.deepEqual(
    sortOptions(
      draft({ mode: "grouped", groupBy: ["medicine_name"], aggregates: [{ field: "*", fn: "count" }] }),
      dataset,
    ).map((option) => option.key),
    ["medicine_name", "count__all"],
  );
});

test("a saved spec round-trips into the editor and drops unknown fields", () => {
  const restored = specToDraft(
    {
      dataset: "sales_lines",
      columns: ["bill_date", "gone_field"],
      filters: [
        { field: "total_amount", op: "between", value: [1, 5] },
        { field: "payment_method", op: "in", value: ["Cash"] },
        { field: "gone_field", op: "eq", value: "x" },
      ],
      sort: [{ field: "bill_date", dir: "asc" }],
      dateFrom: "2026-09-01",
      dateTo: "2026-09-02",
      limit: 500,
    },
    dataset,
  );
  assert.deepEqual(restored.columns, ["bill_date"]);
  assert.equal(restored.filters.length, 2);
  assert.equal(restored.filters[0].value, "1");
  assert.equal(restored.filters[0].value2, "5");
  assert.deepEqual(restored.filters[1].values, ["Cash"]);
  assert.equal(restored.sortKey, "bill_date");
  assert.equal(restored.limit, 500);
});

test("schedule descriptions and recipients", () => {
  assert.equal(describeSchedule({ frequency: "daily", hour: 8, dayOfWeek: null, dayOfMonth: null }), "Daily at 08:00 IST");
  assert.equal(describeSchedule({ frequency: "weekly", hour: 18, dayOfWeek: 1, dayOfMonth: null }), "Every Monday at 18:00 IST");
  assert.equal(describeSchedule({ frequency: "monthly", hour: 7, dayOfWeek: null, dayOfMonth: 28 }), "Monthly on day 28 at 07:00 IST");
  assert.deepEqual(parseRecipients("A@x.in, a@x.in\nb@y.com; nope"), {
    emails: ["a@x.in", "b@y.com"],
    invalid: ["nope"],
  });
  assert.match(describeRunReason("owner_lost_access"), /no longer has access/);
  assert.equal(describeRunReason(null), "");
});
