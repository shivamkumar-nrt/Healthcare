"use client";

import { ClipboardCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BloodBankReturn } from "@/services/blood-bank-returns.service";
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
  useIssueRefs,
  useMasterNames,
  useRequestRefs,
} from "./BloodBankIssueRefs";
import { getReturnRowActions } from "./return.helpers";

interface Props {
  returned: BloodBankReturn | null;
  onClose: () => void;
  onEvaluate: (returned: BloodBankReturn) => void;
}

export function BloodBankReturnSheet({ returned, onClose, onEvaluate }: Props) {
  const { user } = useAuth();
  const can = useBloodBankCan();
  const reasons = useMasterNames("RETURN_REASON");
  const components = useComponentRefs([returned?.componentId]);
  const issues = useIssueRefs([returned?.issueId]);
  const requests = useRequestRefs([returned?.requestId]);

  const component = returned ? components[returned.componentId] : null;
  const canEvaluate = returned
    ? getReturnRowActions(returned.status, can).includes("evaluate")
    : false;
  const person = (id: string | null) =>
    id ? (id === user?.id ? "You" : "Staff member") : "—";

  return (
    <Sheet open={returned !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {returned ? (
          <>
            <SheetHeader variant="brand">
              <SheetTitle>{returned.returnNumber}</SheetTitle>
              <SheetDescription>Return details</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <div className="flex items-center gap-2">
                <BloodBankStatusBadge status={returned.status} />
                {returned.finalOutcome ? (
                  <BloodBankStatusBadge status={returned.finalOutcome} />
                ) : null}
                <BloodGroupBadge group={component?.bloodGroup} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <BloodBankField label="Issue" value={issues[returned.issueId]?.issueNumber ?? "—"} />
                <BloodBankField
                  label="Request"
                  value={requests[returned.requestId]?.requestNumber ?? "—"}
                />
                <BloodBankField label="Component" value={component?.componentNumber ?? "—"} />
                <BloodBankField label="Returned at" value={formatDateTime(returned.returnedAt)} />
                <BloodBankField
                  label="Reason"
                  value={reasons[returned.reason] ?? returned.reason}
                />
                <BloodBankField label="Returned by" value={person(returned.returnedByUserId)} />
              </div>
              {returned.condition ? (
                <BloodBankField label="Condition on return" value={returned.condition} />
              ) : null}
              {returned.remarks ? <BloodBankField label="Remarks" value={returned.remarks} /> : null}
              {returned.status === "EVALUATED" ? (
                <div className="space-y-3 border-t border-gray-200 pt-4 dark:border-zinc-800">
                  <BloodBankField label="Evaluation" value={returned.evaluation ?? "—"} />
                  <div className="grid grid-cols-2 gap-4">
                    <BloodBankField label="Evaluated at" value={formatDateTime(returned.evaluatedAt)} />
                    <BloodBankField label="Evaluated by" value={person(returned.evaluatedByUserId)} />
                  </div>
                </div>
              ) : null}
              {canEvaluate ? (
                <Button
                  type="button"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => onEvaluate(returned)}
                >
                  <ClipboardCheck className="h-3.5 w-3.5" /> Evaluate
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
