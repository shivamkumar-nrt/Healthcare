import assert from "node:assert/strict";
import test from "node:test";

import { formatOptionalPatientDate } from "./view-patient.formatters.ts";

test("formatOptionalPatientDate returns fallback for empty and invalid values", () => {
  assert.equal(
    formatOptionalPatientDate("", { day: "2-digit", month: "short" }),
    "N/A",
  );
  assert.equal(
    formatOptionalPatientDate("not-a-date", { day: "2-digit", month: "short" }),
    "N/A",
  );
});

test("formatOptionalPatientDate formats ISO date-only values safely", () => {
  assert.equal(
    formatOptionalPatientDate("2026-04-18", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }),
    "18 Apr 2026",
  );
});
