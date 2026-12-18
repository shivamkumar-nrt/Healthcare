import test from "node:test";
import assert from "node:assert/strict";
import {
  buildListQuery,
  buildPlainListQuery,
  describeTimeLeft,
  humanizeStatus,
  mapServerErrorToField,
  statusTone,
  todayLocalDate,
  toSortBy,
  withQuery,
} from "./blood-bank.helpers.ts";

test("buildListQuery emits nestjs-paginate syntax and omits empty filters", () => {
  const query = buildListQuery({
    page: 2,
    limit: 25,
    search: "  anil ",
    sortBy: "createdAt:DESC",
    filters: { status: "ACTIVE", bloodGroup: "all", empty: "", missing: undefined },
    ranges: {
      collectedAt: { from: "2026-01-01", to: "2026-01-31" },
      expiresAt: { from: "2026-02-01" },
      other: { to: "2026-03-01" },
      none: {},
    },
  });
  const params = new URLSearchParams(query);
  assert.equal(params.get("page"), "2");
  assert.equal(params.get("limit"), "25");
  assert.equal(params.get("search"), "anil");
  assert.equal(params.get("sortBy"), "createdAt:DESC");
  assert.equal(params.get("filter.status"), "$eq:ACTIVE");
  assert.equal(params.get("filter.bloodGroup"), null);
  assert.equal(params.get("filter.empty"), null);
  assert.equal(params.get("filter.collectedAt"), "$btw:2026-01-01,2026-01-31");
  assert.equal(params.get("filter.expiresAt"), "$gte:2026-02-01");
  assert.equal(params.get("filter.other"), "$lte:2026-03-01");
  assert.equal(params.get("filter.none"), null);
});

test("buildListQuery encodes special characters and withQuery handles empty", () => {
  const query = buildListQuery({ search: "a&b=c" });
  assert.equal(new URLSearchParams(query).get("search"), "a&b=c");
  assert.equal(withQuery("/x", ""), "/x");
  assert.equal(withQuery("/x", "page=1"), "/x?page=1");
});

test("toSortBy falls back when nothing is sorted", () => {
  assert.equal(toSortBy([], "createdAt:DESC"), "createdAt:DESC");
  assert.equal(toSortBy([{ id: "name", desc: false }], "x:DESC"), "name:ASC");
  assert.equal(toSortBy([{ id: "name", desc: true }], "x:DESC"), "name:DESC");
});

test("statusTone and humanizeStatus cover the lifecycle vocabulary", () => {
  assert.equal(statusTone("AVAILABLE"), "success");
  assert.equal(statusTone("QUARANTINE"), "warning");
  assert.equal(statusTone("RESERVED"), "info");
  assert.equal(statusTone("EXPIRED"), "danger");
  assert.equal(statusTone("REACTIVE"), "danger");
  assert.equal(statusTone("DISPOSED"), "neutral");
  assert.equal(statusTone("SOMETHING_NEW"), "neutral");
  assert.equal(statusTone(undefined), "neutral");
  assert.equal(humanizeStatus("PARTIALLY_FULFILLED"), "Partially Fulfilled");
  assert.equal(humanizeStatus(null), "—");
});

test("mapServerErrorToField targets the named field, else root", () => {
  const fields = ["volumeMl", "collectionType"] as const;
  assert.deepEqual(
    mapServerErrorToField(new Error("volumeMl must be a positive number"), fields),
    { field: "volumeMl", message: "volumeMl must be a positive number" },
  );
  assert.equal(mapServerErrorToField(new Error("boom"), fields).field, "root");
  assert.equal(mapServerErrorToField("nope", fields, "Fallback").message, "Fallback");
});

test("describeTimeLeft is reproducible for a fixed clock", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  assert.equal(describeTimeLeft("2026-06-04T04:00:00Z", now), "3d 4h left");
  assert.equal(describeTimeLeft("2026-06-01T05:00:00Z", now), "5h left");
  assert.equal(describeTimeLeft("2026-05-30T00:00:00Z", now), "Expired 2d ago");
  assert.equal(describeTimeLeft(null, now), "—");
});

test("todayLocalDate zero-pads", () => {
  assert.equal(todayLocalDate(new Date(2026, 0, 5)), "2026-01-05");
});

test("buildPlainListQuery sends filters as plain keys and skips empty ones", () => {
  const params = new URLSearchParams(
    buildPlainListQuery({
      page: 1,
      limit: 10,
      search: " x ",
      sortBy: "createdAt:DESC",
      filters: { status: "APPROVED", from: "2026-01-01", to: "", bloodGroup: "all" },
      ranges: { ignored: { from: "a", to: "b" } },
    }),
  );
  assert.equal(params.get("status"), "APPROVED");
  assert.equal(params.get("from"), "2026-01-01");
  assert.equal(params.get("to"), null);
  assert.equal(params.get("bloodGroup"), null);
  assert.equal(params.get("search"), "x");
  assert.equal(params.get("filter.status"), null);
  assert.equal([...params.keys()].some((key) => key.startsWith("filter.")), false);
});
