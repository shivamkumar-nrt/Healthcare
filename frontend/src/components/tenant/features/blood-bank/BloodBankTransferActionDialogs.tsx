"use client";

import { toast } from "sonner";
import {
  bloodBankTransfersService,
  type BloodBankTransfer,
} from "@/services/blood-bank-transfers.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";
import { BloodBankTransferReceiveDialog } from "./BloodBankTransferReceiveDialog";
import type { TransferAction } from "./transfer.helpers";

/** Actions that open a dialog here; view and edit are navigation and handled by the page. */
export type TransferDialogAction = Exclude<TransferAction, "view" | "edit">;

interface Props {
  action: TransferDialogAction | null;
  transfer: BloodBankTransfer | null;
  bankNames: Record<string, string>;
  onClose: () => void;
  /** Called after the server accepted the action, with the updated transfer. */
  onDone: (updated: BloodBankTransfer) => void;
}

/**
 * Confirmations for every lifecycle step of a transfer. Each dialog stays open
 * and shows the server's message when the request is refused (a component that
 * was reserved meanwhile, an expired bag, a double receive).
 */
export function BloodBankTransferActionDialogs({
  action,
  transfer,
  bankNames,
  onClose,
  onDone,
}: Props) {
  if (!transfer || !action) return null;
  const number = transfer.transferNumber;
  const count = transfer.items.length;
  const source = bankNames[transfer.sourceBloodBankId] ?? "the source bank";
  const destination = bankNames[transfer.destinationBloodBankId] ?? "the destination bank";

  const run = (
    call: () => Promise<BloodBankTransfer>,
    success: string,
  ) => async () => {
    const updated = await call();
    toast.success(success);
    onDone(updated);
  };

  const keepOpen = (open: boolean) => {
    if (!open) onClose();
  };

  switch (action) {
    case "request":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Request approval for ${number}?`}
          description={`The ${count} component${count === 1 ? "" : "s"} are checked again and then claimed for this transfer, so no other transfer can use them. An approver then decides.`}
          confirmLabel="Request approval"
          destructive={false}
          onConfirm={run(
            () => bloodBankTransfersService.request(transfer.id),
            `${number} requested`,
          )}
        />
      );
    case "approve":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Approve ${number}?`}
          description={`Approving lets ${source} dispatch the components to ${destination}.`}
          confirmLabel="Approve"
          destructive={false}
          onConfirm={run(
            () => bloodBankTransfersService.approve(transfer.id),
            `${number} approved`,
          )}
        />
      );
    case "reject":
      return (
        <BloodBankCollectionReasonDialog
          open
          onOpenChange={keepOpen}
          title={`Reject ${number}?`}
          description={
            transfer.status === "DISPATCHED" || transfer.status === "IN_TRANSIT"
              ? "The components are already on their way. Rejecting returns them to the source bank's stock."
              : "The transfer is closed and its components are free for other transfers."
          }
          confirmLabel="Reject transfer"
          onConfirm={async (reason) => {
            const updated = await bloodBankTransfersService.reject(transfer.id, reason);
            toast.success(`${number} rejected`);
            onDone(updated);
          }}
        />
      );
    case "dispatch":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Dispatch ${number}?`}
          description={`${count} component${count === 1 ? "" : "s"} leave ${source} and are marked Transferred until ${destination} receives them. Cancelling is no longer possible after dispatch.`}
          confirmLabel="Dispatch"
          destructive={false}
          onConfirm={run(
            () => bloodBankTransfersService.dispatch(transfer.id),
            `${number} dispatched`,
          )}
        />
      );
    case "in-transit":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Mark ${number} in transit?`}
          description="Use this once the shipment has left for the destination."
          confirmLabel="Mark in transit"
          destructive={false}
          onConfirm={run(
            () => bloodBankTransfersService.markInTransit(transfer.id),
            `${number} is in transit`,
          )}
        />
      );
    case "cancel":
      return (
        <BloodBankConfirmDialog
          open
          onOpenChange={keepOpen}
          title={`Cancel ${number}?`}
          description="The transfer is closed and its components are released for other transfers. This cannot be undone."
          confirmLabel="Cancel transfer"
          onConfirm={run(
            () => bloodBankTransfersService.cancel(transfer.id),
            `${number} cancelled`,
          )}
        />
      );
    case "receive":
      return (
        <BloodBankTransferReceiveDialog
          transfer={transfer}
          destinationName={destination}
          onClose={onClose}
          onReceived={onDone}
        />
      );
    default:
      return null;
  }
}
