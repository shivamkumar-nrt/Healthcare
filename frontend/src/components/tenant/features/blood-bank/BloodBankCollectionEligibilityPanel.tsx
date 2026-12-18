"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { BloodBankDonorEligibilityCheck } from "@/services/blood-bank-collections.service";
import { BloodBankErrorBanner, BloodBankField } from "./blood-bank-ui";
import { formatDate } from "./blood-bank.helpers";
import { failedChecks, NOT_ELIGIBLE_MESSAGE } from "./collection.helpers";

interface Props {
  eligibility: BloodBankDonorEligibilityCheck | null;
  checking: boolean;
  error: string | null;
}

/** Result of `donors/:id/eligibility-check`. There is no override for a blocked donor. */
export function BloodBankCollectionEligibilityPanel({
  eligibility,
  checking,
  error,
}: Props) {
  if (checking) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Checking donor eligibility...
      </div>
    );
  }
  if (error) return <BloodBankErrorBanner message={error} />;
  if (!eligibility) return null;

  const failed = failedChecks(eligibility);
  const interval = eligibility.rule
    ? `${eligibility.rule.intervalValue} ${eligibility.rule.intervalUnit.toLowerCase()}`
    : "No donation rule configured";

  return (
    <div
      className={`rounded-lg border p-4 space-y-4 ${
        eligibility.allowed
          ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-900/50 dark:bg-emerald-950/20"
          : "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30"
      }`}
    >
      <div className="flex items-start gap-2">
        {eligibility.allowed ? (
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
        ) : (
          <XCircle className="h-5 w-5 text-red-600 shrink-0" />
        )}
        <div>
          <div className="text-sm" style={{ fontWeight: 600 }}>
            {eligibility.allowed
              ? "Donor is eligible for donation"
              : (eligibility.message?.trim() || NOT_ELIGIBLE_MESSAGE)}
          </div>
          {!eligibility.allowed ? (
            <div className="text-xs text-red-700 dark:text-red-300 mt-0.5">
              A blocked donor cannot be collected. There is no override.
            </div>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <BloodBankField label="Last donation" value={formatDate(eligibility.lastDonationDate)} />
        <BloodBankField label="Donations" value={eligibility.totalDonations} />
        <BloodBankField label="Configured interval" value={interval} />
        <BloodBankField label="Next eligible" value={formatDate(eligibility.nextEligibleDate)} />
        <BloodBankField
          label="Remaining days"
          value={eligibility.remainingDays === null ? "—" : eligibility.remainingDays}
        />
      </div>

      {failed.length > 0 ? (
        <ul className="space-y-1">
          {failed.map((check) => (
            <li
              key={check.code}
              className="flex items-start gap-1.5 text-xs text-red-700 dark:text-red-300"
            >
              <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              {check.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
