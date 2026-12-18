import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  normalizeRemotePatientSearchQuery,
  shouldRequestRemotePatientSearch,
} from "./AppointmentBookingForm.search.helpers.ts";

describe("appointment booking remote patient search helpers", () => {
  test("normalizes whitespace and casing for query comparisons", () => {
    assert.equal(
      normalizeRemotePatientSearchQuery("   RAJesh   Kumar  "),
      "rajesh kumar",
    );
  });

  test("skips request when search results are hidden", () => {
    assert.equal(
      shouldRequestRemotePatientSearch({
        showResults: false,
        normalizedQuery: "ra",
        lastRequestedQuery: null,
      }),
      false,
    );
  });

  test("skips duplicate normalized query requests", () => {
    assert.equal(
      shouldRequestRemotePatientSearch({
        showResults: true,
        normalizedQuery: "rajesh",
        lastRequestedQuery: "rajesh",
      }),
      false,
    );
  });

  test("allows first request for eligible query", () => {
    assert.equal(
      shouldRequestRemotePatientSearch({
        showResults: true,
        normalizedQuery: "rajesh",
        lastRequestedQuery: null,
      }),
      true,
    );
  });
});
