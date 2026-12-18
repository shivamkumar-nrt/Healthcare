import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildExportQuery,
  buildFilterModel,
  filterCatalog,
  filterKeysOf,
  formatReportValue,
  groupCatalog,
  groupTitle,
  isNotConfiguredMessage,
  normalizeFilterValues,
  parseFilterParams,
  parseRecentReports,
  pickColumnKind,
  pushRecentReport,
  serializeFilterParams,
  validateDateRange,
  validateFilterValues,
  type ReportCatalogItem,
} from "./reports.helpers.ts";

const entry = (
  key: string,
  group: string,
  label = key,
  description: string | null = null,
): ReportCatalogItem => ({
  key,
  label,
  group,
  type: "detail",
  description,
  supportedFilters: [],
  exportable: true,
});

describe("catalog grouping and search", () => {
  const entries = [
    entry("a", "wastage", "Wastage by reason"),
    entry("b", "donor", "Donor register", "All donors"),
    entry("c", "zzz-new", "Future report"),
    entry("d", "donor", "Deferred donors"),
  ];

  test("groups follow the documented order, unknown groups last", () => {
    const sections = groupCatalog(entries);
    assert.deepEqual(
      sections.map((s) => s.group),
      ["donor", "wastage", "zzz-new"],
    );
    assert.equal(sections[0].reports.length, 2);
    assert.equal(sections[0].title, "Donors");
    assert.equal(sections[2].title, "zzz new");
  });

  test("every documented group has a human title", () => {
    assert.equal(groupTitle("screening-testing"), "Screening and testing");
    assert.equal(groupTitle("cross-match"), "Cross-match");
  });

  test("search matches label or description, case-insensitively, within a group chip", () => {
    assert.deepEqual(filterCatalog(entries, "DONOR", "").map((e) => e.key), ["b", "d"]);
    assert.deepEqual(filterCatalog(entries, "all donors", "").map((e) => e.key), ["b"]);
    assert.deepEqual(filterCatalog(entries, "donor", "wastage"), []);
    assert.equal(filterCatalog(entries, "  ", "").length, 4);
  });
});

describe("recent reports", () => {
  test("most recent first, de-duplicated, capped at 8", () => {
    let list: string[] = [];
    for (let i = 0; i < 10; i += 1) list = pushRecentReport(list, `r${i}`);
    assert.equal(list.length, 8);
    assert.equal(list[0], "r9");
    list = pushRecentReport(list, "r5");
    assert.equal(list[0], "r5");
    assert.equal(list.filter((k) => k === "r5").length, 1);
  });

  test("corrupt storage values give an empty list", () => {
    assert.deepEqual(parseRecentReports("{nope"), []);
    assert.deepEqual(parseRecentReports('{"a":1}'), []);
    assert.deepEqual(parseRecentReports(null), []);
    assert.deepEqual(parseRecentReports('["a",1,"",null,"b"]'), ["a", "b"]);
  });
});

describe("filter model", () => {
  test("maps declared filters to controls and merges the date range", () => {
    const model = buildFilterModel(
      ["from", "to", "bloodBankId", "bloodGroup", "componentCode", "unitNumber", "withinDays"],
      "inventory",
    );
    assert.deepEqual(
      model.fields.map((f) => f.control),
      ["dateRange", "bank", "bloodGroup", "component", "text", "days"],
    );
    assert.deepEqual(model.unmapped, []);
    assert.deepEqual(filterKeysOf(model), [
      "from",
      "to",
      "bloodBankId",
      "bloodGroup",
      "componentCode",
      "unitNumber",
      "withinDays",
    ]);
  });

  test("offers only what the report declares", () => {
    const model = buildFilterModel(["status"], "donor");
    assert.equal(model.fields.length, 1);
    assert.equal(model.fields[0].key, "status");
  });

  test("reason uses the master matching the report class, else free text", () => {
    const disposal = buildFilterModel(["reasonCode"], "disposal").fields[0];
    assert.equal(disposal.control, "reason");
    assert.equal(disposal.masterType, "DISPOSAL_REASON");
    assert.equal(buildFilterModel(["reasonCode"], "return").fields[0].masterType, "RETURN_REASON");
    const other = buildFilterModel(["reasonCode"], "expiry").fields[0];
    assert.equal(other.control, "text");
    assert.equal(other.masterType, undefined);
  });

  test("unknown filter names are reported, not dropped silently", () => {
    const model = buildFilterModel(["from", "shiny"], "donor");
    assert.deepEqual(model.unmapped, ["shiny"]);
  });
});

describe("validation", () => {
  const model = buildFilterModel(
    ["from", "to", "bloodGroup", "status", "donorId", "withinDays", "unitNumber"],
    "donor",
  );

  test("inverted date range is rejected, equal and open ranges pass", () => {
    assert.equal(validateDateRange("2026-09-10", "2026-09-01"), "From date must not be after To date");
    assert.equal(validateDateRange("2026-09-01", "2026-09-01"), null);
    assert.equal(validateDateRange("2026-09-01", ""), null);
    assert.equal(validateDateRange("", ""), null);
    assert.ok(validateDateRange("2026-02-31", ""));
    assert.ok(validateDateRange("", "garbage"));
  });

  test("reports the range error on the offending field", () => {
    const errors = validateFilterValues({ from: "2026-09-10", to: "2026-09-01" }, model);
    assert.ok(errors.to);
    assert.equal(errors.from, undefined);
    assert.ok(validateFilterValues({ from: "nope" }, model).from);
  });

  test("uuid, blood group, status and withinDays follow the backend DTO", () => {
    assert.ok(validateFilterValues({ donorId: "123" }, model).donorId);
    assert.equal(
      validateFilterValues({ donorId: "8f14e45f-ceea-4e67-8a1c-4a7f3c3d9b11" }, model).donorId,
      undefined,
    );
    assert.ok(validateFilterValues({ bloodGroup: "C+" }, model).bloodGroup);
    assert.equal(validateFilterValues({ bloodGroup: "AB-" }, model).bloodGroup, undefined);
    assert.ok(validateFilterValues({ withinDays: "0" }, model).withinDays);
    assert.ok(validateFilterValues({ withinDays: "91" }, model).withinDays);
    assert.ok(validateFilterValues({ withinDays: "2.5" }, model).withinDays);
    assert.equal(validateFilterValues({ withinDays: "90" }, model).withinDays, undefined);
    assert.ok(validateFilterValues({ unitNumber: "x".repeat(41) }, model).unitNumber);
  });

  test("status is normalised to the backend's A-Z_ pattern before validating", () => {
    assert.deepEqual(normalizeFilterValues({ status: " near expiry " }, ["status"]), {
      status: "NEAR_EXPIRY",
    });
    assert.deepEqual(validateFilterValues({ status: "near expiry" }, model), {});
    assert.ok(validateFilterValues({ status: "A-B" }, model).status);
  });

  test("filters the report does not declare are ignored by validation", () => {
    assert.deepEqual(validateFilterValues({ patientId: "bad" }, model), {});
  });
});

describe("URL and export serialisation", () => {
  const model = buildFilterModel(["from", "to", "bloodGroup", "unitNumber"], "inventory");

  test("round-trips applied filters through the URL", () => {
    const applied = { from: "2026-09-01", to: "2026-09-30", bloodGroup: "O+", unitNumber: "U-1" };
    const qs = serializeFilterParams(applied);
    assert.equal(qs, "from=2026-09-01&to=2026-09-30&bloodGroup=O%2B&unitNumber=U-1");
    assert.deepEqual(parseFilterParams(new URLSearchParams(qs), model), applied);
  });

  test("params the report does not declare never become filters", () => {
    const parsed = parseFilterParams(
      new URLSearchParams("bloodGroup=A%2B&patientId=abc&page=3&withinDays=5"),
      model,
    );
    assert.deepEqual(parsed, { bloodGroup: "A+" });
  });

  test("empty values are not serialised", () => {
    assert.equal(serializeFilterParams({ from: "", to: "  ", bloodGroup: "A+" }), "bloodGroup=A%2B");
  });

  test("export sends format=csv plus exactly the applied filters", () => {
    const applied = { from: "2026-09-01", bloodGroup: "O-" };
    const query = new URLSearchParams(buildExportQuery(applied));
    assert.equal(query.get("format"), "csv");
    assert.deepEqual(
      [...query.keys()].sort(),
      ["bloodGroup", "format", "from"],
    );
    assert.equal(query.get("bloodGroup"), "O-");
  });

  test("export never sends a draft value that was not applied", () => {
    const query = new URLSearchParams(buildExportQuery({}));
    assert.deepEqual([...query.keys()], ["format"]);
  });

  test("export carries the table's current search and sort when set", () => {
    const query = new URLSearchParams(
      buildExportQuery({ bloodGroup: "A+" }, { search: " x ", sortBy: "createdAt:DESC" }),
    );
    assert.equal(query.get("search"), "x");
    assert.equal(query.get("sortBy"), "createdAt:DESC");
    assert.equal(new URLSearchParams(buildExportQuery({}, { search: " " })).has("search"), false);
  });
});

describe("column kinds and formatting", () => {
  test("key hints win for blood group and status", () => {
    assert.equal(pickColumnKind("bloodGroup", ["O+"]), "bloodGroup");
    assert.equal(pickColumnKind("status", ["AVAILABLE"]), "status");
    assert.equal(pickColumnKind("resultStatus", [null, "ACCEPTABLE"]), "status");
    assert.equal(pickColumnKind("eligibilityStatus", []), "status");
  });

  test("falls back to the value's shape", () => {
    assert.equal(pickColumnKind("volumeMl", [null, 450]), "number");
    assert.equal(pickColumnKind("collectedAt", ["2026-09-01T10:30:00.000Z"]), "datetime");
    assert.equal(pickColumnKind("nextEligibleDate", ["2026-09-01"]), "date");
    assert.equal(pickColumnKind("critical", [true]), "boolean");
    assert.equal(pickColumnKind("unitNumber", ["BB-001"]), "text");
  });

  test("unknown or empty columns are plain text", () => {
    assert.equal(pickColumnKind("mystery", []), "text");
    assert.equal(pickColumnKind("mystery", [{ a: 1 } as never]), "text");
    assert.equal(pickColumnKind("status", [5]), "number");
  });

  test("formats values safely", () => {
    assert.equal(formatReportValue("text", null), "—");
    assert.equal(formatReportValue("text", ""), "—");
    assert.equal(formatReportValue("boolean", true), "Yes");
    assert.equal(formatReportValue("boolean", false), "No");
    assert.equal(formatReportValue("number", 1250), "1,250");
    assert.equal(formatReportValue("number", 0), "0");
    assert.match(formatReportValue("date", "2026-09-05"), /^05 Sep(t)? 2026$/);
    assert.equal(formatReportValue("date", "not a date"), "not a date");
    assert.equal(formatReportValue("datetime", "garbage"), "garbage");
    assert.equal(formatReportValue("text", "<img src=x onerror=alert(1)>"), "<img src=x onerror=alert(1)>");
  });
});

describe("not-configured detection", () => {
  test("matches the backend wording only", () => {
    assert.equal(
      isNotConfiguredMessage(
        "The near-expiry window is not configured. Set it in the Blood Bank settings before running this report",
      ),
      true,
    );
    assert.equal(isNotConfiguredMessage('"from" must not be after "to"'), false);
    assert.equal(isNotConfiguredMessage(null), false);
  });
});
