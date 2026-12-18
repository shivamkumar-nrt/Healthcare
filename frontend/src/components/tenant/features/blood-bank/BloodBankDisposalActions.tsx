"use client";

import {
  Ban,
  Check,
  Eye,
  Flame,
  MoreHorizontal,
  ScanSearch,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  bloodBankDisposalService,
  type BloodBankDisposal,
} from "@/services/blood-bank-disposal.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";
import type { DisposalAction } from "./disposal.helpers";

export const DISPOSAL_MENU_ITEMS: Record<
  DisposalAction,
  { label: string; icon: typeof Eye; danger?: boolean }
> = {
  view: { label: "View", icon: Eye },
  review: { label: "Start review", icon: ScanSearch },
  approve: { label: "Approve", icon: Check },
  reject: { label: "Reject", icon: X, danger: true },
  execute: { label: "Carry out disposal", icon: Flame, danger: true },
  cancel: { label: "Cancel disposal", icon: Ban, danger: true },
};

export function BloodBankDisposalRowMenu({
  actions,
  onSelect,
}: {
  actions: DisposalAction[];
  onSelect: (action: DisposalAction) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 w-7 p-0" aria-label="Row actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {actions.map((action) => {
          const entry = DISPOSAL_MENU_ITEMS[action];
          const Icon = entry.icon;
          return (
            <DropdownMenuItem
              key={action}
              onClick={() => onSelect(action)}
              className={entry.danger ? "text-red-600 focus:text-red-600" : undefined}
            >
              <Icon className="mr-2 h-3.5 w-3.5" /> {entry.label}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type DisposalDialogAction = Exclude<DisposalAction, "view">;

interface DialogsProps {
  action: DisposalDialogAction | null;
  disposal: Pick<BloodBankDisposal, "id" | "disposalNumber"> | null;
  onClose: () => void;
  onDone: (updated: BloodBankDisposal) => void;
}

/**
 * Each dialog stays open and shows the server message on refusal, which is how
 * "an approver must differ from the requester" and similar rules reach the user.
 */
export function BloodBankDisposalActionDialogs({
  action,
  disposal,
  onClose,
  onDone,
}: DialogsProps) {
  if (!action || !disposal) return null;
  const number = disposal.disposalNumber;
  const keepOpen = (open: boolean) => {
    if (!open) onClose();
  };
  const run =
    (call: () => Promise<BloodBankDisposal>, success: string) => async () => {
      const updated = await call();
      toast.success(success);
      onDone(updated);
    };

  switch (action) {
    case "review":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Start review of ${number}?`}
          description="Marks the disposal as under review while you check the item and the reason."
          confirmLabel="Start review"
          destructive={false}
          onConfirm={run(() => bloodBankDisposalService.review(disposal.id), `${number} is under review`)}
        />
      );
    case "approve":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Approve ${number}?`}
          description="Approval does not destroy anything yet. A separate step physically carries out the disposal. The approver may need to be a different person from the requester."
          confirmLabel="Approve"
          destructive={false}
          onConfirm={run(() => bloodBankDisposalService.approve(disposal.id), `${number} approved`)}
        />
      );
    case "reject":
      return (
        <BloodBankCollectionReasonDialog
          open
          onOpenChange={keepOpen}
          title={`Reject ${number}?`}
          description="The item goes back to the status it had before the request, as long as that is still valid for it."
          confirmLabel="Reject disposal"
          onConfirm={async (reason) => {
            const updated = await bloodBankDisposalService.reject(disposal.id, reason);
            toast.success(`${number} rejected`);
            onDone(updated);
          }}
        />
      );
    case "execute":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Carry out ${number}?`}
          description="This marks the unit as physically disposed. It cannot be undone, and the item can never be used again."
          confirmLabel="Mark as disposed"
          onConfirm={run(() => bloodBankDisposalService.execute(disposal.id), `${number} disposed`)}
        />
      );
    case "cancel":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Cancel ${number}?`}
          description="The request is closed and the item returns to its previous status. Only the requester or an approver can cancel."
          confirmLabel="Cancel disposal"
          onConfirm={run(() => bloodBankDisposalService.cancel(disposal.id), `${number} cancelled`)}
        />
      );
    default:
      return null;
  }
}
