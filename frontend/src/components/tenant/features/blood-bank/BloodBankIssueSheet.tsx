"use client";

import { ExternalLink, RotateCcw, Syringe } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BloodBankIssue } from "@/services/blood-bank-issues.service";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import {
  useComponentRefs,
  useDepartmentNames,
  useRequestRefs,
} from "./BloodBankIssueRefs";
import { getIssueRowActions } from "./issue.helpers";

interface Props {
  issue: BloodBankIssue | null;
  onClose: () => void;
  onStartTransfusion: (issue: BloodBankIssue) => void;
  onRecordReturn: (issue: BloodBankIssue) => void;
}

export function BloodBankIssueSheet({
  issue,
  onClose,
  onStartTransfusion,
  onRecordReturn,
}: Props) {
  const { navigateTo } = useTenantDashboardContext();
  const { user } = useAuth();
  const can = useBloodBankCan();
  const components = useComponentRefs([issue?.componentId]);
  const requests = useRequestRefs([issue?.requestId]);
  const departments = useDepartmentNames();

  const component = issue ? components[issue.componentId] : null;
  const request = issue ? requests[issue.requestId] : null;
  const actions = issue ? getIssueRowActions(issue.status, can) : [];
  const person = (id: string) => (id === user?.id ? "You" : "Staff member");

  return (
    <Sheet open={issue !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {issue ? (
          <>
            <SheetHeader variant="brand">
              <SheetTitle>{issue.issueNumber}</SheetTitle>
              <SheetDescription>Issue details</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <div className="flex items-center gap-2">
                <BloodBankStatusBadge status={issue.status} />
                <BloodGroupBadge group={component?.bloodGroup} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <BloodBankField label="Request" value={request?.requestNumber ?? "—"} />
                <BloodBankField
                  label="Component"
                  value={component?.componentNumber ?? "—"}
                />
                <BloodBankField label="Component type" value={component?.componentCode ?? "—"} />
                <BloodBankField label="Issued at" value={formatDateTime(issue.issuedAt)} />
                <BloodBankField label="Issued by" value={person(issue.issuedByUserId)} />
                <BloodBankField label="Authorised by" value={person(issue.authorizedByUserId)} />
                <BloodBankField
                  label="Receiving department"
                  value={
                    issue.receivingDepartmentId
                      ? (departments[issue.receivingDepartmentId] ?? "—")
                      : "—"
                  }
                />
                <BloodBankField label="Received by" value={issue.receivedByName ?? "—"} />
              </div>
              {issue.remarks ? (
                <BloodBankField label="Remarks" value={issue.remarks} />
              ) : null}

              <div className="flex flex-wrap gap-2 pt-2">
                {can("tenant:blood_bank.inventory:read") ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => navigateTo(`/blood-bank/inventory/units/${issue.unitId}`)}
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Unit traceability
                  </Button>
                ) : null}
                {actions.includes("startTransfusion") ? (
                  <Button
                    type="button"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => onStartTransfusion(issue)}
                  >
                    <Syringe className="h-3.5 w-3.5" /> Start transfusion
                  </Button>
                ) : null}
                {actions.includes("recordReturn") ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => onRecordReturn(issue)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Record return
                  </Button>
                ) : null}
              </div>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
