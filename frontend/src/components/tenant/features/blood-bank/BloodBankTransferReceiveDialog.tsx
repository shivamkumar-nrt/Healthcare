"use client";

import { useEffect, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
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
import { Switch } from "@/components/ui/switch";
import {
  bloodBankInventoryService,
  type BloodBankStorageLocation,
} from "@/services/blood-bank-inventory.service";
import {
  bloodBankTransfersService,
  type BloodBankTransfer,
} from "@/services/blood-bank-transfers.service";
import { BloodBankErrorBanner, BloodGroupBadge, RequiredMark } from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import { countReceiveDecisions } from "./transfer.helpers";
import {
  receiveFormSchema,
  toReceivePayload,
  type ReceiveFormValues,
} from "./transfer.validation";

interface ReceiveDialogProps {
  transfer: BloodBankTransfer;
  destinationName: string;
  onClose: () => void;
  onReceived: (transfer: BloodBankTransfer) => void;
}

// Mounted only while open, so every session starts from the transfer's items.
export function BloodBankTransferReceiveDialog({
  transfer,
  destinationName,
  onClose,
  onReceived,
}: ReceiveDialogProps) {
  const [locations, setLocations] = useState<BloodBankStorageLocation[]>([]);
  const [locationsLoading, setLocationsLoading] = useState(true);
  const [rootError, setRootError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ReceiveFormValues>({
    resolver: zodResolver(receiveFormSchema),
    defaultValues: {
      storageLocationId: "",
      items: transfer.items.map((item) => ({ componentId: item.componentId, accept: true })),
    },
  });
  const { fields } = useFieldArray({ control, name: "items" });
  const decisions = useWatch({ control, name: "items" });
  const counts = countReceiveDecisions(decisions ?? []);

  useEffect(() => {
    let cancelled = false;
    bloodBankInventoryService
      .listActiveStorageLocations(transfer.destinationBloodBankId)
      .then((response) => {
        if (!cancelled) setLocations(response.data);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load storage locations",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLocationsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [transfer.destinationBloodBankId]);

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const received = await bloodBankTransfersService.receive(
          transfer.id,
          toReceivePayload(values),
        );
        toast.success(`${transfer.transferNumber} received`);
        onReceived(received);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to receive the transfer";
        setRootError(message);
        toast.error(message);
      }
    },
    () => setFocus("storageLocationId"),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Receive {transfer.transferNumber}</DialogTitle>
          <DialogDescription>
            Check each component against the shipment. Accepted items join the stock of{" "}
            {destinationName}; refused items return to the source bank.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="receive-location" className="text-xs">
              Storage location <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="storageLocationId"
              render={({ field }) => (
                <Select
                  value={field.value || undefined}
                  onValueChange={field.onChange}
                  disabled={locationsLoading}
                >
                  <SelectTrigger id="receive-location" className="w-full">
                    <SelectValue
                      placeholder={locationsLoading ? "Loading..." : "Choose a location"}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {locations.map((location) => (
                      <SelectItem key={location.id} value={location.id}>
                        {location.name} ({location.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {!locationsLoading && locations.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {destinationName} has no active storage locations yet. Add one under Blood
                Banks before receiving accepted stock.
              </p>
            ) : null}
            {errors.storageLocationId ? (
              <p className="text-xs text-red-600">{errors.storageLocationId.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-gray-600 dark:text-zinc-400">
              <span style={{ fontWeight: 600 }}>Components</span>
              <span>
                {counts.accepted} accepted, {counts.returned} returned to source
              </span>
            </div>
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 dark:divide-zinc-900 dark:border-zinc-800">
              {fields.map((field, index) => {
                const item = transfer.items.find((entry) => entry.componentId === field.componentId);
                return (
                  <li key={field.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="text-sm" style={{ fontWeight: 600 }}>
                        {item?.componentNumber ?? "Component"}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
                        <BloodGroupBadge group={item?.bloodGroup} />
                        <span>{item?.componentCode ?? "—"}</span>
                        <span>Exp {formatDateTime(item?.expiresAt)}</span>
                      </div>
                    </div>
                    <Controller
                      control={control}
                      name={`items.${index}.accept`}
                      render={({ field: toggle }) => (
                        <label className="flex shrink-0 items-center gap-2 text-xs">
                          <Switch
                            checked={toggle.value}
                            onCheckedChange={toggle.onChange}
                            showStateLabel={false}
                            aria-label={`Accept ${item?.componentNumber ?? "component"}`}
                          />
                          {toggle.value ? "Accept" : "Return"}
                        </label>
                      )}
                    />
                  </li>
                );
              })}
            </ul>
            {errors.items?.message ? (
              <p className="text-xs text-red-600">{errors.items.message}</p>
            ) : null}
          </div>

          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Confirm receipt
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
