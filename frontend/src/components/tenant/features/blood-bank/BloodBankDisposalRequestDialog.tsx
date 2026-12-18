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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankDisposalService,
  type BloodBankDisposal,
} from "@/services/blood-bank-disposal.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { mapServerErrorToField } from "./blood-bank.helpers";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  BloodBankDisposalTargetPicker,
  type PickedTarget,
} from "./BloodBankDisposalTargetPicker";
import {
  DISPOSABLE_COMPONENT_STATUSES,
  disposalRequestSchema,
  emptyDisposalRequestValues,
  toDisposalPayload,
  type DisposalRequestValues,
  type DisposalTargetKind,
} from "./disposal.validation";

interface RequestDialogProps {
  /** A component chosen elsewhere (the expiry queue); it is shown fixed. */
  preset?: PickedTarget | null;
  onClose: () => void;
  onCreated: (disposal: BloodBankDisposal) => void;
}

const SERVER_FIELDS = ["reason", "category", "remarks"] as const;

// Mounted only while open, so each request starts from a clean form.
export function BloodBankDisposalRequestDialog({
  preset = null,
  onClose,
  onCreated,
}: RequestDialogProps) {
  const [target, setTarget] = useState<PickedTarget | null>(preset);
  const [rootError, setRootError] = useState<string | null>(null);

  const {
    control,
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<DisposalRequestValues>({
    resolver: zodResolver(disposalRequestSchema),
    defaultValues: {
      ...emptyDisposalRequestValues,
      componentId: preset?.id ?? "",
    },
  });
  const kind = useWatch({ control, name: "kind" });

  const changeKind = (next: DisposalTargetKind) => {
    setTarget(null);
    setValue("kind", next);
    setValue("componentId", "");
    setValue("unitId", "");
  };

  const pick = (next: PickedTarget | null) => {
    setTarget(next);
    setValue("componentId", next && next.kind === "component" ? next.id : "", {
      shouldValidate: Boolean(next),
    });
    setValue("unitId", next && next.kind === "unit" ? next.id : "", {
      shouldValidate: Boolean(next),
    });
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const created = await bloodBankDisposalService.create(toDisposalPayload(values));
        toast.success(`${created.disposalNumber} requested`);
        onCreated(created);
      } catch (error) {
        const mapped = mapServerErrorToField(error, SERVER_FIELDS);
        setRootError(mapped.message);
        toast.error(mapped.message);
      }
    },
    (invalid) => {
      if (invalid.reasonCode) document.getElementById("disposal-reason")?.focus();
      else if (invalid.remarks) setFocus("remarks");
      else if (invalid.category) setFocus("category");
    },
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Request disposal</DialogTitle>
          <DialogDescription>
            Sends the item for review. Nothing is destroyed until the disposal is approved and then
            carried out as a separate step.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {!preset ? (
            <div className="flex gap-2" role="group" aria-label="What to dispose">
              {(["component", "unit"] as const).map((option) => (
                <Button
                  key={option}
                  type="button"
                  size="sm"
                  variant={kind === option ? "default" : "outline"}
                  onClick={() => changeKind(option)}
                >
                  {option === "component" ? "A component" : "A rejected unit"}
                </Button>
              ))}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label className="text-xs">
              {kind === "component" ? "Component" : "Rejected unit"} <RequiredMark />
            </Label>
            <BloodBankDisposalTargetPicker
              kind={kind}
              value={target}
              onChange={pick}
              statusOptions={DISPOSABLE_COMPONENT_STATUSES}
              defaultStatus="EXPIRED"
              disabled={Boolean(preset) || isSubmitting}
            />
            {errors.componentId ? (
              <p className="text-xs text-red-600">{errors.componentId.message}</p>
            ) : null}
            {errors.unitId ? <p className="text-xs text-red-600">{errors.unitId.message}</p> : null}
            {kind === "unit" ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Only a rejected unit with no components can be disposed as a whole.
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="disposal-reason" className="text-xs">
              Reason <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="reasonCode"
              render={({ field }) => (
                <BloodBankMasterSelect
                  id="disposal-reason"
                  type="DISPOSAL_REASON"
                  value={field.value}
                  onChange={(code) => field.onChange(code)}
                  placeholder="Choose a reason"
                />
              )}
            />
            {errors.reasonCode ? (
              <p className="text-xs text-red-600">{errors.reasonCode.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="disposal-category" className="text-xs">
              Category
            </Label>
            <Input
              id="disposal-category"
              maxLength={80}
              placeholder="Optional, for example Expired stock"
              {...register("category")}
            />
            {errors.category ? (
              <p className="text-xs text-red-600">{errors.category.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="disposal-remarks" className="text-xs">
              Remarks
            </Label>
            <Textarea id="disposal-remarks" rows={3} maxLength={2000} {...register("remarks")} />
            {errors.remarks ? <p className="text-xs text-red-600">{errors.remarks.message}</p> : null}
          </div>

          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Request disposal
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
