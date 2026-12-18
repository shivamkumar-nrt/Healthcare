"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BloodBankAssessment } from "@/services/blood-bank-eligibility.service";
import { BloodBankField, BloodBankStatusBadge } from "./blood-bank-ui";
import { formatDate, formatDateTime } from "./blood-bank.helpers";
import { describeInterval, describeRemainingDays, parseIntervalSnapshot } from "./eligibility.helpers";

export function BloodBankAssessmentDrawer({
  assessment,
  onClose,
}: {
  assessment: BloodBankAssessment | null;
  onClose: () => void;
}) {
  const snapshot = assessment ? parseIntervalSnapshot(assessment.intervalCheck) : null;

  return (
    <Sheet open={assessment !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        {assessment && snapshot ? (
          <>
            <SheetHeader variant="brand">
              <SheetTitle>Eligibility assessment</SheetTitle>
              <SheetDescription>
                {assessment.donorNumber ?? "Donor"} · {formatDateTime(assessment.assessedAt)}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-5 px-4 pb-6">
              <div className="grid grid-cols-2 gap-4">
                <BloodBankField
                  label="Outcome"
                  value={<BloodBankStatusBadge status={assessment.status} />}
                />
                <BloodBankField label="Deferred until" value={formatDate(assessment.deferredUntil)} />
                <BloodBankField label="Reason" value={assessment.reason ?? "—"} />
                <BloodBankField label="Notes" value={assessment.notes ?? "—"} />
                <BloodBankField
                  label="Screenings used"
                  value={String(assessment.screeningIds.length)}
                />
                <BloodBankField
                  label="Used by collection"
                  value={assessment.consumedByCollectionId ? "Yes" : "Not yet"}
                />
              </div>

              <section>
                <h3 className="mb-1 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  Interval check at assessment time
                </h3>
                <p className="mb-3 text-xs text-gray-500 dark:text-zinc-400">
                  A frozen snapshot; later donations or rule changes do not alter it.
                  {snapshot.evaluatedAt ? ` Evaluated ${formatDateTime(snapshot.evaluatedAt)}.` : ""}
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <BloodBankField
                    label="Rule"
                    value={describeInterval(snapshot.intervalValue, snapshot.intervalUnit)}
                  />
                  <BloodBankField label="Donation type" value={snapshot.donationType ?? "Default"} />
                  <BloodBankField label="Last donation" value={formatDate(snapshot.lastDonationDate)} />
                  <BloodBankField label="Next eligible date" value={formatDate(snapshot.nextEligibleDate)} />
                  <BloodBankField
                    label="Remaining"
                    value={describeRemainingDays(snapshot.remainingDays)}
                  />
                  <BloodBankField
                    label="Interval result"
                    value={
                      snapshot.allowed === null ? (
                        "—"
                      ) : (
                        <BloodBankStatusBadge
                          status={snapshot.allowed ? "APPROVED" : "REJECTED"}
                          label={snapshot.allowed ? "Allowed" : "Blocked"}
                        />
                      )
                    }
                  />
                </div>
                {snapshot.checks.length > 0 ? (
                  <ul className="mt-3 space-y-1">
                    {snapshot.checks.map((item) => (
                      <li
                        key={`${item.code}-${item.message}`}
                        className="flex items-start gap-2 text-xs text-gray-800 dark:text-zinc-200"
                      >
                        {item.passed ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                        )}
                        <span>
                          <span className="sr-only">{item.passed ? "Passed: " : "Failed: "}</span>
                          {item.message}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
