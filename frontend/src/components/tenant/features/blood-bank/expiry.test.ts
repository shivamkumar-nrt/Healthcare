import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  expiryToneFromHours,
  parseExpiryTab,
  readThresholdMeta,
  shouldShowThresholdNote,
  summarizeExpiryRun,
} from "./expiry.helpers.ts";

describe("expiry tabs", () => {
  test("parses a known tab and falls back to near expiry", () => {
    assert.equal(parseExpiryTab("expired"), "expired");
    assert.equal(parseExpiryTab("events"), "events");
    assert.equal(parseExpiryTab("queue"), "queue");
    assert.equal(parseExpiryTab("nonsense"), "near");
    assert.equal(parseExpiryTab(null), "near");
    assert.equal(parseExpiryTab(undefined), "near");
  });
});

describe("threshold meta", () => {
  test("detects an unconfigured threshold and keeps the server message", () => {
    const meta = readThresholdMeta({
      thresholdConfigured: false,
      message: "Near-expiry threshold is not configured.",
    });
    assert.deepEqual(meta, {
      configured: false,
      message: "Near-expiry threshold is not configured.",
    });
  });

  test("treats a configured flag, a missing flag and bad input as configured", () => {
    assert.equal(readThresholdMeta({ thresholdConfigured: true }).configured, true);
    assert.equal(readThresholdMeta({ itemsPerPage: 20 }).configured, true);
    assert.equal(readThresholdMeta(null).configured, true);
    assert.equal(readThresholdMeta("x").configured, true);
  });

  test("the note shows only on the near-expiry tab", () => {
    const missing = readThresholdMeta({ thresholdConfigured: false });
    assert.equal(shouldShowThresholdNote("near", missing), true);
    assert.equal(shouldShowThresholdNote("expired", missing), false);
    assert.equal(shouldShowThresholdNote("queue", missing), false);
    assert.equal(shouldShowThresholdNote("near", readThresholdMeta({})), false);
  });
});

describe("expiry tone", () => {
  test("red when expired, orange while still valid, neutral when unknown", () => {
    assert.equal(expiryToneFromHours(-1), "danger");
    assert.equal(expiryToneFromHours(0), "orange");
    assert.equal(expiryToneFromHours(12.5), "orange");
    assert.equal(expiryToneFromHours(null), "neutral");
    assert.equal(expiryToneFromHours(Number.NaN), "neutral");
  });
});

describe("run summary", () => {
  test("lists all four counters with correct plurals", () => {
    assert.equal(
      summarizeExpiryRun({ nearExpiry: 1, expired: 2, reservationsReleased: 1, failed: 0 }),
      "1 near-expiry item flagged, 2 items marked expired, 1 reservation released, 0 failed",
    );
  });
});
