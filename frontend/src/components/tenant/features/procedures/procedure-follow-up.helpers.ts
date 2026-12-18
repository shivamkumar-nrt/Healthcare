import type { FollowUpFrequency } from "@/components/tenant/features/consultations/follow-up-date.helpers";

/**
 * The procedure record's follow-up, expressed the way the consultation screen
 * expresses it: a number and a unit ("2" + "Week"), not a typed phrase.
 *
 * The record used to store only `nextSessionAfter` as free text, so these
 * helpers both read that text back into the structured pair and write it out
 * again — anything already reading the phrase (an older record, a printed
 * sheet) keeps seeing what it always did.
 */

const UNIT_TO_FREQUENCY: Array<{ match: RegExp; frequency: FollowUpFrequency }> =
  [
    { match: /^d(ay|ays|aily)?$/, frequency: "daily" },
    { match: /^w(k|ks|eek|eeks|eekly)?$/, frequency: "weekly" },
    { match: /^m(o|os|onth|onths|onthly)?$/, frequency: "monthly" },
  ];

const FREQUENCY_UNIT: Record<FollowUpFrequency, string> = {
  daily: "day",
  weekly: "week",
  monthly: "month",
};

export interface ProcedureFollowUpInterval {
  count: string;
  frequency: FollowUpFrequency | "";
}

/**
 * Reads "4 weeks", "2 Week", "1 month" back into the pair the fields hold.
 * Anything it cannot read returns blanks rather than a guess — a record whose
 * phrase was "after the wedding" must not become "1 day".
 */
export function parseProcedureFollowUpInterval(
  value: string | null | undefined,
): ProcedureFollowUpInterval {
  const match = /^\s*(\d{1,3})\s*([a-z]+)\s*$/i.exec(value ?? "");
  if (!match) {
    return { count: "", frequency: "" };
  }

  const count = Number.parseInt(match[1], 10);
  if (!Number.isFinite(count) || count < 1) {
    return { count: "", frequency: "" };
  }

  const unit = match[2].toLowerCase();
  const frequency = UNIT_TO_FREQUENCY.find((entry) => entry.match.test(unit))
    ?.frequency;

  return frequency ? { count: String(count), frequency } : { count: "", frequency: "" };
}

/** The pair as the phrase the record has always stored: "2 weeks". */
export function formatProcedureFollowUpInterval(
  count: string,
  frequency: FollowUpFrequency | "" | null | undefined,
): string {
  const periods = Number.parseInt(count?.trim() ?? "", 10);
  if (!frequency || !Number.isFinite(periods) || periods < 1) {
    return "";
  }

  const unit = FREQUENCY_UNIT[frequency];
  return `${periods} ${unit}${periods === 1 ? "" : "s"}`;
}
