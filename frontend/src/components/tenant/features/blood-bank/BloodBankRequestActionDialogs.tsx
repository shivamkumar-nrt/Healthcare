"use client";

import { toast } from "sonner";
import {
  bloodBankRequestsService,
  type BloodRequest,
  type BloodRequestAction,
} from "@/services/blood-bank-requests.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";

export type RequestWorkflowAction = Extract<
  BloodRequestAction,
  "submit" | "acknowledge" | "approve" | "reject" | "cancel" | "complete"
>;

const SUCCESS: Record<RequestWorkflowAction, string> = {
  submit: "submitted",
  acknowledge: "acknowledged",
  approve: "approved",
  reject: "rejected",
  cancel: "cancelled",
  complete: "completed",
};

const CONFIRM_COPY: Record<
  "submit" | "acknowledge" | "approve" | "complete",
  { title: string; description: (number: string) => string; label: string }
> = {
  submit: {
    title: "Submit request",
    description: (number) =>
      `Submit ${number} to the blood bank? It can no longer be edited once submitted.`,
    label: "Submit",
  },
  acknowledge: {
    title: "Acknowledge request",
    description: (number) =>
      `Acknowledge ${number} as received and under review by the blood bank?`,
    label: "Acknowledge",
  },
  approve: {
    title: "Approve request",
    description: (number) =>
      `Approve ${number}? Cross-matching and reservation can start once it is approved.`,
    label: "Approve",
  },
  complete: {
    title: "Complete request",
    description: (number) =>
      `Mark ${number} as completed? No further units can be allocated to it.`,
    label: "Complete",
  },
};

/** Confirmation (or reason) dialogs for every request workflow action; shared by the list and the detail hub. */
export function BloodBankRequestActionDialogs({
  pending,
  onClose,
  onDone,
}: {
  pending: { action: RequestWorkflowAction; request: BloodRequest } | null;
  onClose: () => void;
  onDone: (updated: BloodRequest) => void;
}) {
  if (!pending) return null;
  const { action, request } = pending;

  const run = async (reason?: string) => {
    const updated = await bloodBankRequestsService.act(request.id, action, reason);
    toast.success(`Request ${request.requestNumber} ${SUCCESS[action]}`);
    onDone(updated);
  };

  if (action === "reject" || action === "cancel") {
    return (
      <BloodBankCollectionReasonDialog
        open
        onOpenChange={(open) => !open && onClose()}
        title={action === "reject" ? "Reject request" : "Cancel request"}
        description={
          action === "reject"
            ? `Reject ${request.requestNumber}. The reason is recorded and shown to the requester.`
            : `Cancel ${request.requestNumber}. Any reservations on it should be released first. This cannot be undone.`
        }
        confirmLabel={action === "reject" ? "Reject request" : "Cancel request"}
        onConfirm={run}
      />
    );
  }

  const copy = CONFIRM_COPY[action];
  return (
    <BloodBankConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={copy.title}
      description={copy.description(request.requestNumber)}
      confirmLabel={copy.label}
      destructive={false}
      onConfirm={() => run()}
    />
  );
}
