import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  buildAiFeatureUsage,
  formatTokenCount,
  unattributedAiUsage,
} from "./ai-feature-usage.helpers.ts";

function row(key: string, tokens: number, charge: number, calls = 1) {
  return {
    key,
    requestCount: calls,
    totalTokens: tokens,
    totalCharge: charge,
    creditUnits: 0,
  };
}

describe("folding AI spend onto the switches that control it", () => {
  test("one switch adds up every purpose it covers", () => {
    const usage = buildAiFeatureUsage({
      byFeature: [
        row("ai_prescription:appointment_transcription", 1200, 4.5),
        row("ai_prescription:appointment_prescription", 800, 3.5),
        row("ai_prescription:rag_context", 300, 1),
        row("ai_reporting:report_chat", 500, 2),
      ],
    });

    assert.equal(usage.ai_prescription.totalTokens, 2300);
    assert.equal(usage.ai_prescription.totalCharge, 9);
    assert.equal(usage.ai_prescription.requestCount, 3);
    assert.equal(usage.report_chat.totalTokens, 500);
  });

  test("purposes sharing a feature name land on their own switches", () => {
    // `ai_reporting` covers three different screens; they must not pool.
    const usage = buildAiFeatureUsage({
      byFeature: [
        row("ai_reporting:report_chat", 100, 1),
        row("ai_reporting:clinical_summary", 200, 2),
        row("ai_reporting:patient_journey_history", 400, 4),
      ],
    });

    assert.equal(usage.report_chat.totalTokens, 100);
    assert.equal(usage.clinical_summary.totalTokens, 200);
    assert.equal(usage.patient_journey.totalTokens, 400);
  });

  test("a feature claiming every purpose takes whatever it is given", () => {
    const usage = buildAiFeatureUsage({
      byFeature: [row("lab_extraction:anything", 90, 0.5)],
    });

    assert.equal(usage.lab_extraction.totalTokens, 90);
  });

  test("a feature with no usage reads as zero, not as missing", () => {
    const usage = buildAiFeatureUsage({ byFeature: [] });

    assert.equal(usage.clinical_summary.totalTokens, 0);
    assert.equal(usage.clinical_summary.totalCharge, 0);
    assert.equal(usage.clinical_summary.requestCount, 0);
  });

  test("a summary from a backend without the breakdown still renders", () => {
    const usage = buildAiFeatureUsage(null);
    assert.equal(usage.ai_prescription.totalTokens, 0);
    assert.deepEqual(unattributedAiUsage(undefined), []);
  });

  test("spend no switch claims is surfaced rather than swallowed", () => {
    const stray = row("ai_reporting:something_new", 700, 3);
    const unattributed = unattributedAiUsage({
      byFeature: [row("ai_reporting:report_chat", 100, 1), stray],
    });

    assert.deepEqual(unattributed, [stray]);
  });
});

describe("token counts stay readable", () => {
  test("thousands and millions are shortened, small counts are not", () => {
    assert.equal(formatTokenCount(0), "0");
    assert.equal(formatTokenCount(940), "940");
    assert.equal(formatTokenCount(1200), "1.2k");
    assert.equal(formatTokenCount(48_000), "48k");
    assert.equal(formatTokenCount(2_400_000), "2.4M");
    assert.equal(formatTokenCount(24_000_000), "24M");
  });
});

describe("the AI Reporting screen", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "TenantAiReportingSettings.tsx"),
    "utf8",
  );

  test("lists every AI feature with its own switch and its spend", () => {
    assert.match(source, /Where AI is used/);
    assert.match(source, /AI_FEATURE_CATALOGUE\.map\(\(feature\)/);
    assert.match(source, /setValue\(`featureToggles\.\$\{feature\.key\}`/);
    assert.match(source, /formatTokenCount\(spend\?\.totalTokens \?\? 0\)/);
    assert.match(source, /formatCurrencyAmount\(spend\?\.totalCharge \?\? 0/);
  });

  test("the switches are saved with the rest of the settings", () => {
    assert.match(source, /featureToggles: values\.featureToggles/);
    assert.match(source, /featureToggles: updated\.featureToggles/);
  });

  test("a failed usage read does not block the switches", () => {
    assert.match(source, /setUsageError\(true\)/);
    assert.match(source, /Usage figures could not be loaded/);
  });
});
