import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  formatProcedureFollowUpInterval,
  parseProcedureFollowUpInterval,
} from "./procedure-follow-up.helpers.ts";

describe("the procedure record's follow-up interval", () => {
  test("reads a stored phrase back into the number and the unit", () => {
    assert.deepEqual(parseProcedureFollowUpInterval("4 weeks"), {
      count: "4",
      frequency: "weekly",
    });
    assert.deepEqual(parseProcedureFollowUpInterval("2 Week"), {
      count: "2",
      frequency: "weekly",
    });
    assert.deepEqual(parseProcedureFollowUpInterval(" 1 month "), {
      count: "1",
      frequency: "monthly",
    });
    assert.deepEqual(parseProcedureFollowUpInterval("10 days"), {
      count: "10",
      frequency: "daily",
    });
  });

  test("refuses to guess at a phrase it cannot read", () => {
    for (const value of [
      "",
      null,
      undefined,
      "after the wedding",
      "soon",
      "0 weeks",
      "2 fortnights",
      "weeks",
    ]) {
      assert.deepEqual(
        parseProcedureFollowUpInterval(value),
        { count: "", frequency: "" },
        `expected ${JSON.stringify(value)} to be left blank`,
      );
    }
  });

  test("writes the pair back as the phrase the record has always stored", () => {
    assert.equal(formatProcedureFollowUpInterval("2", "weekly"), "2 weeks");
    assert.equal(formatProcedureFollowUpInterval("1", "weekly"), "1 week");
    assert.equal(formatProcedureFollowUpInterval("3", "monthly"), "3 months");
    assert.equal(formatProcedureFollowUpInterval("10", "daily"), "10 days");
  });

  test("an unanswered interval writes nothing", () => {
    assert.equal(formatProcedureFollowUpInterval("", "weekly"), "");
    assert.equal(formatProcedureFollowUpInterval("2", ""), "");
    assert.equal(formatProcedureFollowUpInterval("0", "weekly"), "");
  });

  test("what it writes, it can read back", () => {
    for (const [count, frequency] of [
      ["1", "daily"],
      ["2", "weekly"],
      ["6", "monthly"],
    ] as const) {
      assert.deepEqual(
        parseProcedureFollowUpInterval(
          formatProcedureFollowUpInterval(count, frequency),
        ),
        { count, frequency },
      );
    }
  });
});

describe("the procedure record screen", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
    "utf8",
  );
  // The shared atoms the wizard's five steps are drawn from. The tri-state
  // Yes/No lives here now that the consultation step asks with it too.
  const atoms = fs.readFileSync(
    path.join(import.meta.dirname, "procedure-record-ui.tsx"),
    "utf8",
  );

  test("Yes/No answers can be cleared by tapping the chosen side again", () => {
    assert.match(
      atoms,
      /onClick=\{\(\) => onChange\(value === option \? undefined : option\)\}/,
    );
    assert.match(atoms, /onChange: \(value: boolean \| undefined\) => void/);
    // A cleared answer leaves the map instead of being stored as a No.
    assert.match(source, /delete next\[item\];/);
  });

  test("an unanswered response item hydrates as unanswered, not as No", () => {
    assert.match(source, /if \(typeof answer === "boolean"\) \{/);
    assert.doesNotMatch(source, /acc\[item\] = Boolean\(/);
  });

  test("follow-up asks for a number and a unit, like the consultation does", () => {
    assert.match(source, /label="Numbers"/);
    assert.match(source, /label="Frequency"/);
    assert.match(source, /value: "daily", label: "Day"/);
    assert.match(source, /value: "weekly", label: "Week"/);
    assert.match(source, /value: "monthly", label: "Month"/);
    assert.match(source, /label="Follow-Up Notes"/);
    // The free-text "next session advised after" box is gone.
    assert.doesNotMatch(source, /label="Next session advised after"/);
  });

  test("the date is calculated from the interval and left alone once picked", () => {
    assert.match(source, /calculateFollowUpDate\(/);
    assert.match(source, /followUpDateTouched: true/);
    assert.match(source, /if \(followUpDateTouched\) \{\s*return;/);
    // The phrase is still written for anything reading the old key.
    assert.match(source, /nextSessionAfter: formatProcedureFollowUpInterval\(/);
  });
});
