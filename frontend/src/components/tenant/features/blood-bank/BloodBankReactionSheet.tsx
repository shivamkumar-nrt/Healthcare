"use client";

import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { BloodBankReaction } from "@/services/blood-bank-reactions.service";
import { BloodBankField, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import { useMasterNames, useTransfusionRefs } from "./BloodBankIssueRefs";
import { getReactionRowActions } from "./reaction.helpers";

interface Props {
  reaction: BloodBankReaction | null;
  onClose: () => void;
  onUpdate: (reaction: BloodBankReaction) => void;
}

export function BloodBankReactionSheet({ reaction, onClose, onUpdate }: Props) {
  const can = useBloodBankCan();
  const categories = useMasterNames("REACTION_CATEGORY");
  const transfusions = useTransfusionRefs([reaction?.transfusionId]);
  const canUpdate = reaction ? getReactionRowActions(reaction.investigationStatus, can).includes("update") : false;

  return (
    <Sheet open={reaction !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        {reaction ? (
          <>
            <SheetHeader variant="brand">
              <SheetTitle>{reaction.reactionNumber}</SheetTitle>
              <SheetDescription>Reaction report</SheetDescription>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-6">
              <BloodBankStatusBadge status={reaction.investigationStatus} />
              <div className="grid grid-cols-2 gap-4">
                <BloodBankField
                  label="Transfusion"
                  value={transfusions[reaction.transfusionId]?.transfusionNumber ?? "—"}
                />
                <BloodBankField label="Occurred at" value={formatDateTime(reaction.occurredAt)} />
                <BloodBankField
                  label="Category"
                  value={reaction.category ? (categories[reaction.category] ?? reaction.category) : "—"}
                />
              </div>
              {reaction.notes ? (
                <BloodBankField label="Notes" value={<span className="whitespace-pre-line">{reaction.notes}</span>} />
              ) : null}
              {reaction.resolution ? (
                <BloodBankField
                  label="Resolution"
                  value={<span className="whitespace-pre-line">{reaction.resolution}</span>}
                />
              ) : null}
              {canUpdate ? (
                <Button type="button" size="sm" className="gap-1.5" onClick={() => onUpdate(reaction)}>
                  <Pencil className="h-3.5 w-3.5" /> Update investigation
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
