"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export type StaffOnboardingReviewAction = "correction" | "reject";

/** The API's own limits on the note (StaffOnboardingReviewNoteDto). */
export const REVIEW_NOTE_MIN = 3;
export const REVIEW_NOTE_MAX = 2000;

const COPY: Record<
  StaffOnboardingReviewAction,
  {
    title: string;
    description: string;
    label: string;
    placeholder: string;
    confirm: string;
  }
> = {
  correction: {
    title: "Send for correction",
    description:
      "The onboarding goes back to the staff member with a new link and this note. They correct it and submit again; they cannot sign in until you approve.",
    label: "What needs to be corrected",
    placeholder:
      "e.g. Please upload a clear copy of your council registration.",
    confirm: "Send for correction",
  },
  reject: {
    title: "Reject onboarding",
    description:
      "The staff member is told this reason, their link stops working and they cannot sign in.",
    label: "Reason for rejecting",
    placeholder: "e.g. The registration number could not be verified.",
    confirm: "Reject onboarding",
  },
};

/**
 * Asks for the note that goes to the member when a submitted onboarding is
 * sent back or rejected - both need one, so the member knows what to do or
 * why.
 */
export function StaffOnboardingReviewDialog({
  action,
  staffName,
  onClose,
  onConfirm,
}: {
  /** Which answer is being given; null keeps the dialog closed. */
  action: StaffOnboardingReviewAction | null;
  staffName: string;
  onClose: () => void;
  /** Sends the answer; the dialog stays open until it settles. */
  onConfirm: (note: string) => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (action) setNote("");
  }, [action]);

  if (!action) return null;
  const copy = COPY[action];
  const trimmed = note.trim();
  const tooShort = trimmed.length < REVIEW_NOTE_MIN;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !sending) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {copy.title} - {staffName}
          </DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="onboarding-review-note">{copy.label}</Label>
          <Textarea
            id="onboarding-review-note"
            rows={4}
            maxLength={REVIEW_NOTE_MAX}
            placeholder={copy.placeholder}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            The staff member sees this note in the email.
          </p>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={action === "reject" ? "destructive" : "default"}
            disabled={sending || tooShort}
            onClick={async () => {
              setSending(true);
              try {
                await onConfirm(trimmed);
              } finally {
                setSending(false);
              }
            }}
          >
            {sending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            {copy.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
