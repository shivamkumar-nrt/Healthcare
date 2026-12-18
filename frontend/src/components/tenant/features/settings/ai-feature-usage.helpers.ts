import {
  AI_FEATURE_CATALOGUE,
  type AiFeatureDefinition,
  type AiFeatureKey,
} from "@/services/settings.service";
import type { AiUsageBreakdown, AiUsageSummary } from "@/services/ai-usage.service";

/**
 * What one AI feature has actually cost, folded out of the usage summary.
 *
 * The summary reports spend per `feature:purpose` pair, because one switch
 * covers several of them — the consultation scribe transcribes, prescribes and
 * takes intake under one key. This adds those pairs up per switch, so the
 * switchboard can answer "where is AI being used, and what has it cost" from
 * the same rows the switches control.
 */
export interface AiFeatureUsage {
  key: AiFeatureKey;
  requestCount: number;
  totalTokens: number;
  totalCharge: number;
  creditUnits: number;
}

const EMPTY_USAGE = {
  requestCount: 0,
  totalTokens: 0,
  totalCharge: 0,
  creditUnits: 0,
};

function belongsToFeature(definition: AiFeatureDefinition, key: string): boolean {
  // The breakdown key is `feature:purpose`; a purpose can itself contain no
  // colon, so splitting on the first one is enough.
  const separator = key.indexOf(":");
  const feature = separator === -1 ? key : key.slice(0, separator);
  const purpose = separator === -1 ? "" : key.slice(separator + 1);

  return definition.usage.some(
    (entry) =>
      entry.feature === feature &&
      (entry.purposes.length === 0 || entry.purposes.includes(purpose)),
  );
}

export function buildAiFeatureUsage(
  summary: Pick<AiUsageSummary, "byFeature"> | null | undefined,
): Record<AiFeatureKey, AiFeatureUsage> {
  const rows: AiUsageBreakdown[] = summary?.byFeature ?? [];

  return AI_FEATURE_CATALOGUE.reduce(
    (state, definition) => {
      state[definition.key] = rows
        .filter((row) => belongsToFeature(definition, row.key))
        .reduce<AiFeatureUsage>(
          (totals, row) => ({
            key: definition.key,
            requestCount: totals.requestCount + (row.requestCount ?? 0),
            totalTokens: totals.totalTokens + (row.totalTokens ?? 0),
            totalCharge: totals.totalCharge + (row.totalCharge ?? 0),
            creditUnits: totals.creditUnits + (row.creditUnits ?? 0),
          }),
          { key: definition.key, ...EMPTY_USAGE },
        );
      return state;
    },
    {} as Record<AiFeatureKey, AiFeatureUsage>,
  );
}

/** Spend the switchboard cannot attribute — a feature recorded before it existed. */
export function unattributedAiUsage(
  summary: Pick<AiUsageSummary, "byFeature"> | null | undefined,
): AiUsageBreakdown[] {
  return (summary?.byFeature ?? []).filter(
    (row) =>
      !AI_FEATURE_CATALOGUE.some((definition) =>
        belongsToFeature(definition, row.key),
      ),
  );
}

export function formatTokenCount(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens >= 10_000_000 ? 0 : 1)}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(tokens >= 10_000 ? 0 : 1)}k`;
  }
  return String(Math.max(0, Math.round(tokens)));
}
