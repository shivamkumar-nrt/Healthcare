"use client";

import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankReactionsService,
  type BloodBankReaction,
} from "@/services/blood-bank-reactions.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus } from "./blood-bank.helpers";
import { toReactionUpdatePayload } from "./reaction.helpers";
import {
  allowedReactionStatuses,
  reactionUpdateSchema,
  type ReactionUpdateValues,
} from "./reaction.validation";

interface Props {
  reaction: BloodBankReaction;
  onClose: () => void;
  onDone: (updated: BloodBankReaction) => void;
}

export function BloodBankReactionUpdateDialog({ reaction, onClose, onDone }: Props) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ReactionUpdateValues>({
    resolver: zodResolver(reactionUpdateSchema),
    defaultValues: {
      current: reaction.investigationStatus,
      investigationStatus: reaction.investigationStatus,
      resolution: reaction.resolution ?? "",
    },
  });
  const target = useWatch({ control, name: "investigationStatus" });
  const options = allowedReactionStatuses(reaction.investigationStatus);

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const updated = await bloodBankReactionsService.update(
          reaction.id,
          toReactionUpdatePayload(values),
        );
        toast.success(`Reaction ${reaction.reactionNumber} updated`);
        onDone(updated);
      } catch (error) {
        setRootError(error instanceof Error ? error.message : "Failed to update investigation");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "resolution") as keyof ReactionUpdateValues),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Update investigation</DialogTitle>
            <DialogDescription>
              {reaction.reactionNumber}: the status can only move forward. A resolved
              reaction can no longer be changed.
            </DialogDescription>
          </DialogHeader>
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <div className="space-y-1.5">
            <Label htmlFor="reaction-status" className="text-xs">
              Investigation status <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="investigationStatus"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                  <SelectTrigger
                    id="reaction-status"
                    ref={field.ref}
                    aria-invalid={Boolean(errors.investigationStatus)}
                    className="h-9 text-sm w-full"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((value) => (
                      <SelectItem key={value} value={value}>
                        {humanizeStatus(value)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.investigationStatus ? (
              <p className="text-xs text-red-600">{errors.investigationStatus.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reaction-resolution" className="text-xs">
              Resolution {target === "RESOLVED" ? <RequiredMark /> : null}
            </Label>
            <Textarea
              id="reaction-resolution"
              rows={3}
              maxLength={4000}
              aria-invalid={Boolean(errors.resolution)}
              {...register("resolution")}
            />
            {errors.resolution ? (
              <p className="text-xs text-red-600">{errors.resolution.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
