"use client";

import { useState } from "react";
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
  bloodBankWastageService,
  type BloodBankWastage,
} from "@/services/blood-bank-wastage.service";
import { BloodBankErrorBanner, RequiredMark, useBloodBankCan } from "./blood-bank-ui";
import { BLOOD_GROUPS, mapServerErrorToField } from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import {
  BloodBankDisposalTargetPicker,
  type PickedTarget,
} from "./BloodBankDisposalTargetPicker";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  BloodBankWastageDisposalLink,
  type LinkedDisposal,
} from "./BloodBankWastageDisposalLink";
import { toLocalDateTimeInput, WASTAGE_PERMISSIONS, WASTAGE_SCOPE_NOTE } from "./wastage.helpers";
import {
  emptyWastageFormValues,
  toWastagePayload,
  wastageFormSchema,
  type WastageFormValues,
} from "./wastage.validation";

const SERVER_FIELDS = ["volume", "reason", "remarks"] as const;
const FIELD_IDS: Record<string, string> = {
  bloodBankId: "wastage-bank",
  componentCode: "wastage-code",
  bloodGroup: "wastage-group",
  volumeMl: "wastage-volume",
  reasonCode: "wastage-reason",
  wastedAt: "wastage-at",
  remarks: "wastage-remarks",
};

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600">{message}</p> : null;
}

// Mounted only while open, so each record starts from a clean form.
export function BloodBankWastageFormDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (wastage: BloodBankWastage) => void;
}) {
  const can = useBloodBankCan();
  const [component, setComponent] = useState<PickedTarget | null>(null);
  const [disposal, setDisposal] = useState<LinkedDisposal | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const [maxTime] = useState(() => toLocalDateTimeInput(new Date()));

  const {
    control,
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<WastageFormValues>({
    resolver: zodResolver(wastageFormSchema),
    defaultValues: { ...emptyWastageFormValues, wastedAt: maxTime },
  });

  const pickComponent = (next: PickedTarget | null) => {
    setComponent(next);
    setValue("componentId", next?.id ?? "", { shouldValidate: Boolean(next) });
    if (next) {
      // Bank, code, group and volume come from the component on the server.
      setValue("bloodBankId", next.bloodBankId);
      setValue("componentCode", next.componentCode ?? "");
      setValue("bloodGroup", next.bloodGroup);
      setValue("volumeMl", next.volumeMl ? String(next.volumeMl) : "");
    }
  };

  const linkDisposal = (next: LinkedDisposal | null) => {
    setDisposal(next);
    setValue("disposalId", next?.id ?? "");
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const created = await bloodBankWastageService.create(toWastagePayload(values));
        toast.success(`${created.wastageNumber} recorded`);
        onCreated(created);
      } catch (error) {
        const mapped = mapServerErrorToField(error, SERVER_FIELDS);
        setRootError(mapped.message);
        toast.error(mapped.message);
      }
    },
    (invalid) => {
      const first = Object.keys(invalid).find((key) => FIELD_IDS[key]);
      if (first) document.getElementById(FIELD_IDS[first])?.focus();
    },
  );

  const manual = !component;

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Record wastage</DialogTitle>
          <DialogDescription>{WASTAGE_SCOPE_NOTE}</DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          {can(WASTAGE_PERMISSIONS.inventoryRead) ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Component (optional)</Label>
              <BloodBankDisposalTargetPicker
                kind="component"
                value={component}
                onChange={pickComponent}
                statusOptions={["AVAILABLE", "QUARANTINE", "RESERVED", "RETURNED", "EXPIRED", "REJECTED"]}
                disabled={isSubmitting}
              />
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Pick a component to take its blood bank, type, group and volume from stock. Leave it
                empty to enter them by hand.
              </p>
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="wastage-bank" className="text-xs">
                Blood bank {manual ? <RequiredMark /> : null}
              </Label>
              <Controller
                control={control}
                name="bloodBankId"
                render={({ field }) => (
                  <BloodBankBankSelect
                    id="wastage-bank"
                    value={field.value}
                    disabled={!manual}
                    onChange={(id) => field.onChange(id)}
                  />
                )}
              />
              <FieldError message={errors.bloodBankId?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wastage-code" className="text-xs">
                Component type {manual ? <RequiredMark /> : null}
              </Label>
              <Controller
                control={control}
                name="componentCode"
                render={({ field }) => (
                  <BloodBankMasterSelect
                    id="wastage-code"
                    type="COMPONENT"
                    value={field.value}
                    disabled={!manual}
                    onChange={(code) => field.onChange(code)}
                    placeholder="Choose a type"
                  />
                )}
              />
              <FieldError message={errors.componentCode?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wastage-group" className="text-xs">
                Blood group {manual ? <RequiredMark /> : null}
              </Label>
              <Controller
                control={control}
                name="bloodGroup"
                render={({ field }) => (
                  <Select
                    value={field.value || undefined}
                    onValueChange={field.onChange}
                    disabled={!manual}
                  >
                    <SelectTrigger id="wastage-group" className="w-full">
                      <SelectValue placeholder="Choose a group" />
                    </SelectTrigger>
                    <SelectContent>
                      {BLOOD_GROUPS.map((group) => (
                        <SelectItem key={group} value={group}>
                          {group}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError message={errors.bloodGroup?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wastage-volume" className="text-xs">
                Volume wasted (mL) {manual ? <RequiredMark /> : null}
              </Label>
              <Input
                id="wastage-volume"
                inputMode="numeric"
                maxLength={4}
                aria-invalid={Boolean(errors.volumeMl)}
                {...register("volumeMl")}
              />
              <FieldError message={errors.volumeMl?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wastage-reason" className="text-xs">
                Reason <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="reasonCode"
                render={({ field }) => (
                  <BloodBankMasterSelect
                    id="wastage-reason"
                    type="WASTAGE_REASON"
                    value={field.value}
                    onChange={(code) => field.onChange(code)}
                    placeholder="Choose a reason"
                  />
                )}
              />
              <FieldError message={errors.reasonCode?.message} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wastage-at" className="text-xs">
                Wasted at <RequiredMark />
              </Label>
              <Input
                id="wastage-at"
                type="datetime-local"
                max={maxTime}
                aria-invalid={Boolean(errors.wastedAt)}
                {...register("wastedAt")}
              />
              <FieldError message={errors.wastedAt?.message} />
            </div>
          </div>

          {can(WASTAGE_PERMISSIONS.disposalRead) ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Linked disposal (optional)</Label>
              <BloodBankWastageDisposalLink
                value={disposal}
                onChange={linkDisposal}
                disabled={isSubmitting}
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="wastage-remarks" className="text-xs">
              Remarks
            </Label>
            <Textarea id="wastage-remarks" rows={3} maxLength={2000} {...register("remarks")} />
            <FieldError message={errors.remarks?.message} />
          </div>

          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Record wastage
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
