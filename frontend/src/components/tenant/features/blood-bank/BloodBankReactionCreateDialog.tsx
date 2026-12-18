"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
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
import { Input } from "@/components/ui/input";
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
import {
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { humanizeStatus } from "./blood-bank.helpers";
import { useComponentRefs } from "./BloodBankIssueRefs";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { toReactionPayload } from "./reaction.helpers";
import { reactionCreateSchema, type ReactionCreateValues } from "./reaction.validation";
import { nowLocalDateTime } from "./transfusion.helpers";

interface Props {
  initialTransfusionId?: string | null;
  onClose: () => void;
  onDone: (created: BloodBankReaction) => void;
}

export function BloodBankReactionCreateDialog({
  initialTransfusionId,
  onClose,
  onDone,
}: Props) {
  const [transfusions, setTransfusions] = useState<BloodBankTransfusion[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ReactionCreateValues>({
    resolver: zodResolver(reactionCreateSchema),
    defaultValues: {
      transfusionId: initialTransfusionId ?? "",
      occurredAt: nowLocalDateTime(),
      category: "",
      notes: "",
    },
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const page = await bloodBankTransfusionsService.listForReaction();
        let rows = page.data;
        if (initialTransfusionId && !rows.some((row) => row.id === initialTransfusionId)) {
          const linked = await bloodBankTransfusionsService
            .get(initialTransfusionId)
            .catch(() => null);
          if (linked) rows = [linked, ...rows];
        }
        if (!cancelled) setTransfusions(rows);
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Failed to load transfusions");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialTransfusionId]);

  const components = useComponentRefs(transfusions.map((t) => t.componentId));
  const options = useMemo(
    () =>
      transfusions.map((t) => ({
        id: t.id,
        label: [
          t.transfusionNumber,
          components[t.componentId]?.componentNumber,
          humanizeStatus(t.status),
        ]
          .filter(Boolean)
          .join(" · "),
      })),
    [transfusions, components],
  );

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const created = await bloodBankReactionsService.create(toReactionPayload(values));
        toast.success(`Reaction ${created.reactionNumber} reported`);
        onDone(created);
      } catch (error) {
        setRootError(error instanceof Error ? error.message : "Failed to report reaction");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "transfusionId") as keyof ReactionCreateValues),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Report reaction</DialogTitle>
            <DialogDescription>
              Record that a reaction was observed. This creates an investigation record;
              it does not replace clinical care.
            </DialogDescription>
          </DialogHeader>
          {loadError ? <BloodBankErrorBanner message={loadError} /> : null}
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <div className="space-y-1.5">
            <Label htmlFor="reaction-transfusion" className="text-xs">
              Transfusion <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="transfusionId"
              render={({ field }) => (
                <Select
                  value={field.value}
                  onValueChange={field.onChange}
                  disabled={loading || isSubmitting}
                >
                  <SelectTrigger
                    id="reaction-transfusion"
                    ref={field.ref}
                    aria-invalid={Boolean(errors.transfusionId)}
                    className="h-9 text-sm w-full"
                  >
                    <SelectValue placeholder={loading ? "Loading..." : "Select a transfusion"} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((option) => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.transfusionId ? (
              <p className="text-xs text-red-600">{errors.transfusionId.message}</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reaction-occurred" className="text-xs">
                Occurred at <RequiredMark />
              </Label>
              <Input
                id="reaction-occurred"
                type="datetime-local"
                className="h-9 text-sm"
                aria-invalid={Boolean(errors.occurredAt)}
                {...register("occurredAt")}
              />
              {errors.occurredAt ? (
                <p className="text-xs text-red-600">{errors.occurredAt.message}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="reaction-category" className="text-xs">
                Category
              </Label>
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <BloodBankMasterSelect
                    id="reaction-category"
                    type="REACTION_CATEGORY"
                    value={field.value}
                    onChange={(code) => field.onChange(code)}
                    disabled={isSubmitting}
                    allowNone
                    placeholder="Select category"
                  />
                )}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reaction-notes" className="text-xs">
              Notes
            </Label>
            <Textarea
              id="reaction-notes"
              rows={3}
              maxLength={4000}
              aria-invalid={Boolean(errors.notes)}
              {...register("notes")}
            />
            {errors.notes ? <p className="text-xs text-red-600">{errors.notes.message}</p> : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || loading}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Report reaction
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
