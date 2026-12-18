"use client";

import { ArrowRight } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { BloodRequest, BloodRequestIssue } from "@/services/blood-bank-requests.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import { useComponentLabels } from "./BloodBankFlowLabels";

/** Read-only list; issuing itself happens on the Issues tab (deep-linked from each reservation). */
export function BloodBankRequestIssuesPanel({
  request,
  issues,
}: {
  request: BloodRequest;
  issues: BloodRequestIssue[];
}) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const labels = useComponentLabels(issues.map((row) => row.componentId));

  return (
    <Card className="p-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 dark:border-zinc-800 px-4 py-3">
        <div>
          <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Issued units
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Units handed over for this request.
          </p>
        </div>
        {can("tenant:blood_bank.issue:read") ? (
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5"
            onClick={() =>
              navigateTo(`/blood-bank/issues?requestId=${encodeURIComponent(request.id)}`)
            }
          >
            Open issues <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>

      {issues.length === 0 ? (
        <BloodBankEmptyState
          title="Nothing issued yet"
          description="Issue a unit from an active reservation."
        />
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
          {issues.map((issue) => {
            const label = labels[issue.componentId];
            return (
              <li key={issue.id} className="px-4 py-3 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm" style={{ fontWeight: 600 }}>
                    {issue.issueNumber}
                  </span>
                  <BloodBankStatusBadge status={issue.status} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                  <span>{label?.componentNumber ?? "Component"}</span>
                  <BloodGroupBadge group={label?.bloodGroup} />
                  <span>Issued {formatDateTime(issue.issuedAt)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
