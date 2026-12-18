"use client";

import { useEffect, useRef, useState } from "react";
import { Controller, useForm, useWatch, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { bloodBankTransfersService } from "@/services/blood-bank-transfers.service";
import {
  BloodBankErrorBanner,
  BloodBankFormSection,
  RequiredMark,
} from "./blood-bank-ui";
import { mapServerErrorToField } from "./blood-bank.helpers";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import {
  BloodBankTransferItemPicker,
  type PickedComponent,
} from "./BloodBankTransferItemPicker";
import {
  emptyTransferFormValues,
  toTransferCreatePayload,
  toTransferUpdatePayload,
  transferFormSchema,
  type TransferFormValues,
} from "./transfer.validation";

const SERVER_FIELDS = ["remarks", "reason", "destination", "component"] as const;
const FIELD_IDS: Record<string, string> = {
  sourceBloodBankId: "transfer-source",
  destinationBloodBankId: "transfer-destination",
  reason: "transfer-reason",
  remarks: "transfer-remarks",
};

function focusFirstInvalid(errors: FieldErrors<TransferFormValues>) {
  const first = Object.keys(errors)[0];
  const id = first ? FIELD_IDS[first] : undefined;
  if (id) document.getElementById(id)?.focus();
  else if (first === "componentIds") {
    document.getElementById("transfer-items")?.scrollIntoView({ block: "center" });
  }
}

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-red-500">{message}</p> : null;
}

export function BloodBankTransferFormPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const isEdit = Boolean(id);
  const [loading, setLoading] = useState(isEdit);
  const [number, setNumber] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedComponent[]>([]);
  const [rootError, setRootError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<TransferFormValues>({
    resolver: zodResolver(transferFormSchema),
    defaultValues: emptyTransferFormValues,
  });

  const sourceBankId = useWatch({ control, name: "sourceBloodBankId" });
  const loadedRef = useRef<{ values: TransferFormValues; picked: PickedComponent[] } | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    bloodBankTransfersService
      .get(id)
      .then((transfer) => {
        if (cancelled) return;
        if (transfer.status !== "DRAFT") {
          setBlocked(`${transfer.transferNumber} is ${transfer.status.toLowerCase().replace(/_/g, " ")}; only a draft transfer can be edited.`);
          return;
        }
        setNumber(transfer.transferNumber);
        const loadedPicked = transfer.items.map((item) => ({
          id: item.componentId,
          componentNumber: item.componentNumber,
          componentCode: item.componentCode,
          bloodGroup: item.bloodGroup,
          expiresAt: item.expiresAt,
        }));
        const values: TransferFormValues = {
          sourceBloodBankId: transfer.sourceBloodBankId,
          destinationBloodBankId: transfer.destinationBloodBankId,
          reason: transfer.reason ?? "",
          remarks: transfer.remarks ?? "",
          componentIds: transfer.items.map((item) => item.componentId),
        };
        loadedRef.current = { values, picked: loadedPicked };
        setPicked(loadedPicked);
        reset(values);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Failed to load transfer";
        toast.error(message);
        setBlocked(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, reset]);

  const updatePicked = (next: PickedComponent[]) => {
    setPicked(next);
    setValue(
      "componentIds",
      next.map((item) => item.id),
      { shouldValidate: true, shouldDirty: true },
    );
  };

  const onSubmit = async (values: TransferFormValues) => {
    setRootError(null);
    try {
      const saved =
        isEdit && id
          ? await bloodBankTransfersService.update(id, toTransferUpdatePayload(values))
          : await bloodBankTransfersService.create(toTransferCreatePayload(values));
      toast.success(`${saved.transferNumber} ${isEdit ? "updated" : "created as a draft"}`);
      navigateTo(`/blood-bank/transfers/${saved.id}`, { replace: true });
    } catch (error) {
      const mapped = mapServerErrorToField(error, SERVER_FIELDS);
      setRootError(mapped.message);
      if (mapped.field === "destination") {
        setError("destinationBloodBankId", { type: "server", message: mapped.message });
      }
      toast.error(mapped.message);
    }
  };

  const submit = handleSubmit(onSubmit, focusFirstInvalid);

  if (loading) {
    return (
      <div className="space-y-4 px-4 pt-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const title = isEdit ? `Edit ${number ?? "transfer"}` : "New Transfer";

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Transfers", onClick: () => navigateTo("/blood-bank/transfers") },
          { label: isEdit ? "Edit" : "Create" },
        ]}
        actions={
          blocked
            ? []
            : [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: () => {
                    reset(loadedRef.current?.values ?? emptyTransferFormValues);
                    setPicked(loadedRef.current?.picked ?? []);
                  },
                  variant: "outline",
                  disabled: isSubmitting,
                },
                {
                  label: isEdit ? "Save Changes" : "Create Draft",
                  icon: isSubmitting ? Loader2 : Save,
                  onClick: () => void submit(),
                  variant: "primary",
                  disabled: isSubmitting,
                },
              ]
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pb-4 pt-4">
        {blocked ? (
          <div className="space-y-3">
            <BloodBankErrorBanner message={blocked} />
            <Button variant="outline" onClick={() => navigateTo("/blood-bank/transfers")}>
              Back to transfers
            </Button>
          </div>
        ) : (
          <form
            onSubmit={(event) => void submit(event)}
            noValidate
            className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
          >
            <BloodBankFormSection
              title="Route"
              description="Transfers move stock between blood banks of this hospital only. The source bank cannot be changed once the draft exists."
            >
              {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <Label htmlFor="transfer-source" className="mb-2 block text-xs font-medium">
                    Source blood bank <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="sourceBloodBankId"
                    render={({ field }) => (
                      <BloodBankBankSelect
                        id="transfer-source"
                        value={field.value}
                        disabled={isEdit}
                        onChange={(bankId) => {
                          if (bankId !== getValues("sourceBloodBankId")) updatePicked([]);
                          field.onChange(bankId);
                        }}
                      />
                    )}
                  />
                  <FieldError message={errors.sourceBloodBankId?.message} />
                </div>
                <div>
                  <Label htmlFor="transfer-destination" className="mb-2 block text-xs font-medium">
                    Destination blood bank <RequiredMark />
                  </Label>
                  <Controller
                    control={control}
                    name="destinationBloodBankId"
                    render={({ field }) => (
                      <BloodBankBankSelect
                        id="transfer-destination"
                        value={field.value}
                        onChange={(bankId) => field.onChange(bankId)}
                      />
                    )}
                  />
                  <FieldError message={errors.destinationBloodBankId?.message} />
                </div>
                <div>
                  <Label htmlFor="transfer-reason" className="mb-2 block text-xs font-medium">
                    Reason
                  </Label>
                  <Controller
                    control={control}
                    name="reason"
                    render={({ field }) => (
                      <BloodBankMasterSelect
                        id="transfer-reason"
                        type="TRANSFER_REASON"
                        value={field.value}
                        onChange={(code) => field.onChange(code)}
                        allowNone
                        placeholder="No reason"
                      />
                    )}
                  />
                  <FieldError message={errors.reason?.message} />
                </div>
              </div>
              <div>
                <Label htmlFor="transfer-remarks" className="mb-2 block text-xs font-medium">
                  Remarks
                </Label>
                <Controller
                  control={control}
                  name="remarks"
                  render={({ field }) => (
                    <Textarea
                      id="transfer-remarks"
                      rows={3}
                      maxLength={2000}
                      value={field.value}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />
                <FieldError message={errors.remarks?.message} />
              </div>
            </BloodBankFormSection>

            <BloodBankFormSection
              title="Components"
              description="Only AVAILABLE components of the source bank can be sent. Each component can be in one open transfer at a time."
            >
              <div id="transfer-items">
                <BloodBankTransferItemPicker
                  sourceBloodBankId={sourceBankId}
                  picked={picked}
                  onChange={updatePicked}
                  disabled={isSubmitting}
                />
                <FieldError message={errors.componentIds?.message} />
              </div>
            </BloodBankFormSection>

            <div className="flex justify-end gap-2 border-t border-gray-200 px-4 py-3 dark:border-zinc-800 md:px-6">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={() => navigateTo("/blood-bank/transfers")}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="gap-1.5">
                {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {isEdit ? "Save Changes" : "Create Draft"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
