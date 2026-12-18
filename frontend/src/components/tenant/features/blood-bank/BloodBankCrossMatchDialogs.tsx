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
  bloodBankCrossMatchService,
  type BloodCrossMatch,
} from "@/services/blood-bank-crossmatch.service";
import type { BloodBankInventoryItem } from "@/services/blood-bank-inventory.service";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";
import {
  BloodBankCandidateComponentPicker,
  BloodBankRequestPicker,
} from "./BloodBankRequestPickers";
import type { CrossMatchRowAction } from "./crossmatch.helpers";
import {
  crossMatchCreateSchema,
  crossMatchResultSchema,
  type CrossMatchCreateValues,
  type CrossMatchResultValues,
} from "./crossmatch.validation";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600 mt-1">{message}</p> : null;
}

/**
 * New cross-match: pick an approved request, then an AVAILABLE component of the
 * requested type, and record the patient sample. With `fixedRequest` (opened from
 * a request page) the request step is skipped.
 */
export function BloodBankCrossMatchCreateDialog({
  open,
  onOpenChange,
  fixedRequest,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fixedRequest?: BloodRequest;
  onCreated: (crossMatch: BloodCrossMatch) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <CreateDialogBody
          fixedRequest={fixedRequest}
          onClose={() => onOpenChange(false)}
          onCreated={onCreated}
        />
      ) : null}
    </Dialog>
  );
}

// Mounted only while open, so every opening starts from a clean form.
function CreateDialogBody({
  fixedRequest,
  onClose,
  onCreated,
}: {
  fixedRequest?: BloodRequest;
  onClose: () => void;
  onCreated: (crossMatch: BloodCrossMatch) => void;
}) {
  const [request, setRequest] = useState<BloodRequest | null>(fixedRequest ?? null);
  const [component, setComponent] = useState<BloodBankInventoryItem | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CrossMatchCreateValues>({
    resolver: zodResolver(crossMatchCreateSchema),
    defaultValues: {
      requestId: fixedRequest?.id ?? "",
      componentId: "",
      sampleReference: "",
    },
  });

  const submit = handleSubmit(
    async (values) => {
      try {
        const created = await bloodBankCrossMatchService.create(values);
        toast.success(`Cross-match ${created.crossMatchNumber} created`);
        onCreated(created);
        onClose();
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to create cross-match";
        setError("root", { type: "server", message });
        toast.error(message);
      }
    },
    (invalid) => {
      const first = Object.keys(invalid)[0];
      if (first) document.getElementById(`xm-${first}`)?.focus();
    },
  );

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>New cross-match</DialogTitle>
        <DialogDescription>
          Match an available unit against the patient sample. The unit is only held once a compatible
          cross-match is reserved.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="xm-requestId" className="text-xs">
            Request <RequiredMark />
          </Label>
          {fixedRequest ? (
            <div className="text-sm" style={{ fontWeight: 600 }}>
              {fixedRequest.requestNumber} · {fixedRequest.bloodGroup} · {fixedRequest.componentCode}
            </div>
          ) : (
            <BloodBankRequestPicker
              id="xm-requestId"
              value={request}
              invalid={Boolean(errors.requestId)}
              onChange={(next) => {
                setRequest(next);
                setComponent(null);
                setValue("requestId", next?.id ?? "", { shouldValidate: true });
                setValue("componentId", "");
              }}
            />
          )}
          <FieldError message={errors.requestId?.message} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="xm-componentId" className="text-xs">
            Component <RequiredMark />
          </Label>
          <BloodBankCandidateComponentPicker
            id="xm-componentId"
            request={request}
            value={component}
            invalid={Boolean(errors.componentId)}
            onChange={(next) => {
              setComponent(next);
              setValue("componentId", next?.id ?? "", { shouldValidate: true });
            }}
          />
          <FieldError message={errors.componentId?.message} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="xm-sampleReference" className="text-xs">
            Patient sample reference <RequiredMark />
          </Label>
          <Input
            id="xm-sampleReference"
            maxLength={80}
            placeholder="Sample tube or barcode"
            className="h-9 text-sm"
            aria-invalid={Boolean(errors.sampleReference)}
            {...register("sampleReference")}
          />
          <FieldError message={errors.sampleReference?.message} />
        </div>
        {errors.root?.message ? <BloodBankErrorBanner message={errors.root.message} /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting}
            style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
          >
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Create cross-match
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function ResultDialog({
  crossMatch,
  onClose,
  onDone,
}: {
  crossMatch: BloodCrossMatch;
  onClose: () => void;
  onDone: (updated: BloodCrossMatch) => void;
}) {
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CrossMatchResultValues>({
    resolver: zodResolver(crossMatchResultSchema),
    defaultValues: { remarks: "" },
  });

  const submit = handleSubmit(async (values) => {
    try {
      const updated = await bloodBankCrossMatchService.recordResult(crossMatch.id, {
        status: values.status,
        ...(values.remarks ? { remarks: values.remarks } : {}),
      });
      toast.success(`Cross-match ${updated.crossMatchNumber} recorded as ${values.status.toLowerCase()}`);
      onDone(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to record result";
      setError("root", { type: "server", message });
      toast.error(message);
    }
  });

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record result</DialogTitle>
          <DialogDescription>
            Cross-match {crossMatch.crossMatchNumber}. An incompatible result cannot be changed afterwards.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="xm-result-status" className="text-xs">
              Result <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value ?? ""} onValueChange={field.onChange}>
                  <SelectTrigger id="xm-result-status" className="h-9 text-sm w-full">
                    <SelectValue placeholder="Select result" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="COMPATIBLE">Compatible</SelectItem>
                    <SelectItem value="INCOMPATIBLE">Incompatible</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError message={errors.status?.message} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="xm-result-remarks" className="text-xs">
              Remarks
            </Label>
            <Textarea id="xm-result-remarks" rows={3} maxLength={2000} {...register("remarks")} />
            <FieldError message={errors.remarks?.message} />
          </div>
          {errors.root?.message ? <BloodBankErrorBanner message={errors.root.message} /> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            >
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save result
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Result dialog, verify confirmation or cancel reason, depending on the chosen action. */
export function BloodBankCrossMatchActionDialogs({
  pending,
  onClose,
  onDone,
}: {
  pending: { action: CrossMatchRowAction; crossMatch: BloodCrossMatch } | null;
  onClose: () => void;
  onDone: (updated: BloodCrossMatch) => void;
}) {
  if (!pending) return null;
  const { action, crossMatch } = pending;

  if (action === "result") {
    return <ResultDialog crossMatch={crossMatch} onClose={onClose} onDone={onDone} />;
  }

  if (action === "verify") {
    return (
      <BloodBankConfirmDialog
        open
        onOpenChange={(open) => !open && onClose()}
        title="Verify cross-match"
        description={`Confirm that ${crossMatch.crossMatchNumber} was independently checked and is compatible.`}
        confirmLabel="Verify"
        destructive={false}
        onConfirm={async () => {
          const updated = await bloodBankCrossMatchService.verify(crossMatch.id);
          toast.success(`Cross-match ${updated.crossMatchNumber} verified`);
          onDone(updated);
        }}
      />
    );
  }

  return (
    <BloodBankCollectionReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Cancel cross-match"
      description={`Cancel ${crossMatch.crossMatchNumber}. The unit stays in stock but this match can no longer be reserved.`}
      confirmLabel="Cancel cross-match"
      onConfirm={async (reason) => {
        const updated = await bloodBankCrossMatchService.cancel(crossMatch.id, reason);
        toast.success(`Cross-match ${updated.crossMatchNumber} cancelled`);
        onDone(updated);
      }}
    />
  );
}
