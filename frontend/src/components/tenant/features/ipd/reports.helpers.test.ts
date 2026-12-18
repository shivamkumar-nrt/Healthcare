import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { base64ToBytes, csvCell, formatPercent, presetRange, reportQuery, seriesMax, toCsv } from "./reports.helpers.ts";

describe("preset ranges", () => {
  const today = new Date(2026, 9, 8);
  it("covers today, a week, thirty days and the month so far, ending today", () => {
    assert.deepEqual(presetRange("today", today), { from: "2026-10-08", to: "2026-10-08" });
    assert.deepEqual(presetRange("last7", today), { from: "2026-10-02", to: "2026-10-08" });
    assert.deepEqual(presetRange("last30", today), { from: "2026-09-09", to: "2026-10-08" });
    assert.deepEqual(presetRange("thisMonth", today), { from: "2026-10-01", to: "2026-10-08" });
  });
  it("crosses a year end", () => {
    assert.deepEqual(presetRange("last7", new Date(2027, 0, 3)), { from: "2026-12-28", to: "2027-01-03" });
  });
});

describe("csv", () => {
  it("quotes commas, quotes and line breaks", () => {
    assert.equal(csvCell("a,b"), '"a,b"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell("one\ntwo"), '"one\ntwo"');
    assert.equal(csvCell("plain"), "plain");
  });

  it("defuses text a spreadsheet would run as a formula, but not numbers", () => {
    assert.equal(csvCell("=HYPERLINK(\"http://x\")"), '"\'=HYPERLINK(""http://x"")"');
    assert.equal(csvCell("+91 98765"), "'+91 98765");
    assert.equal(csvCell("-5 days"), "'-5 days");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell(-5), "-5");
    assert.equal(csvCell(0), "0");
  });

  it("writes empty cells for missing values", () => {
    assert.equal(csvCell(null), "");
    assert.equal(csvCell(undefined), "");
  });

  it("builds a header and one line per row", () => {
    const csv = toCsv(
      [
        { header: "Ward", value: (r: { ward: string; n: number }) => r.ward },
        { header: "Beds", value: (r: { ward: string; n: number }) => r.n },
      ] as never,
      [{ ward: "General, East", n: 12 }],
    );
    assert.equal(csv, 'Ward,Beds\r\n"General, East",12');
  });
});

describe("display", () => {
  it("shows a dash when there is nothing to rate", () => {
    assert.equal(formatPercent(null), "—");
    assert.equal(formatPercent(72.7), "72.7%");
  });
  it("scales bars against the largest value, never by zero", () => {
    assert.equal(seriesMax([0, 0]), 1);
    assert.equal(seriesMax([3, 9, 4]), 9);
  });
});

describe("report requests", () => {
  it("leaves out a parameter that has no value", () => {
    assert.equal(
      reportQuery({ from: "2026-09-01", to: "2026-09-30", windowDays: undefined }),
      "from=2026-09-01&to=2026-09-30",
    );
    assert.equal(reportQuery({ table: "mlc-register", branchId: "" }), "table=mlc-register");
  });

  it("keeps a zero, which is a value", () => {
    assert.equal(reportQuery({ windowDays: 0 }), "windowDays=0");
  });

  it("escapes what it puts in the URL", () => {
    assert.equal(
      reportQuery({ table: "revenue-by-doctor", q: "A&B=C" }),
      "table=revenue-by-doctor&q=A%26B%3DC",
    );
  });
});

describe("base64ToBytes", () => {
  it("round-trips a plain CSV", () => {
    const csv = "Ward,Beds\r\nICU,2";
    const base64 = Buffer.from(csv, "utf8").toString("base64");
    assert.equal(Buffer.from(base64ToBytes(base64)).toString("utf8"), csv);
  });

  it("keeps a non-ASCII name intact, byte for byte", () => {
    // A register carries names like this; decoding as text would mangle them.
    const csv = "Patient\r\nरमेश कुमार\r\nJosé Álvarez";
    const base64 = Buffer.from(csv, "utf8").toString("base64");
    const bytes = base64ToBytes(base64);
    assert.deepEqual([...bytes], [...Buffer.from(csv, "utf8")]);
    assert.equal(Buffer.from(bytes).toString("utf8"), csv);
  });

  it("gives nothing back for nothing", () => {
    assert.equal(base64ToBytes("").length, 0);
  });
});
