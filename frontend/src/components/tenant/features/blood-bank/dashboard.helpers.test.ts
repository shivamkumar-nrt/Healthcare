import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildSummaryStats,
  describeGroupStock,
  formatMonthLabel,
  formatNullableCount,
  formatPercent,
  hasTrendData,
  toTrendRows,
  type SummaryInput,
} from "./dashboard.helpers.ts";

const summary: SummaryInput = {
  units: 40,
  components: {
    available: 20,
    reserved: 4,
    issued: 6,
    quarantine: 3,
    expired: 2,
    disposalPending: 1,
    disposed: 0,
    nearExpiry: null,
  },
  wastage: { count: 2, volumeMl: 700 },
  pendingRequests: 5,
  today: { collections: 1, issues: 2, transfusions: 3 },
  activeDonors: 90,
};

describe("dashboard helpers", () => {
  test("near expiry stays null (not 0) when not configured", () => {
    const stat = buildSummaryStats(summary).find((s) => s.label === "Near expiry");
    assert.equal(stat?.value, null);
    assert.equal(formatNullableCount(stat?.value), "Not configured");
  });

  test("a configured zero is still a zero", () => {
    const stats = buildSummaryStats({
      ...summary,
      components: { ...summary.components, nearExpiry: 0 },
    });
    assert.equal(stats.find((s) => s.label === "Near expiry")?.value, 0);
    assert.equal(formatNullableCount(0), "0");
  });

  test("covers every summary total", () => {
    const labels = buildSummaryStats(summary).map((s) => s.label);
    for (const label of [
      "Units", "Available", "Reserved", "Issued", "Quarantine", "Near expiry",
      "Expired", "Disposal pending", "Disposed", "Wastage", "Pending requests",
      "Collections today", "Issues today", "Transfusions today", "Active donors",
    ]) {
      assert.ok(labels.includes(label), label);
    }
  });

  test("critical only when API says so and a threshold exists", () => {
    const row = {
      bloodGroup: "O-",
      available: 0,
      reserved: 0,
      nearExpiry: null,
      critical: true,
      pendingRequests: 0,
    };
    assert.deepEqual(describeGroupStock(row, true), { critical: true, note: null });
    assert.deepEqual(describeGroupStock({ ...row, critical: false }, true), {
      critical: false,
      note: null,
    });
    const unconfigured = describeGroupStock(row, false);
    assert.equal(unconfigured.critical, false);
    assert.match(unconfigured.note ?? "", /not configured/i);
  });

  test("month labels and trend rows are chronological", () => {
    assert.equal(formatMonthLabel("2026-09"), "Sep 26");
    assert.equal(formatMonthLabel("garbage"), "garbage");
    assert.equal(formatMonthLabel("2026-13"), "2026-13");
    const rows = toTrendRows([
      { month: "2026-02", count: 2 },
      { month: "2026-01", count: 1 },
    ]);
    assert.deepEqual(
      rows.map((r) => r.label),
      ["Jan 26", "Feb 26"],
    );
    assert.deepEqual(toTrendRows(undefined), []);
  });

  test("empty trends are detected", () => {
    assert.equal(hasTrendData([{ month: "2026-01", count: 0 }]), false);
    assert.equal(hasTrendData([{ month: "2026-01", count: 2 }]), true);
    assert.equal(hasTrendData(null), false);
  });

  test("percent formatting", () => {
    assert.equal(formatPercent(0.256), "26%");
    assert.equal(formatPercent(null), "—");
  });
});
