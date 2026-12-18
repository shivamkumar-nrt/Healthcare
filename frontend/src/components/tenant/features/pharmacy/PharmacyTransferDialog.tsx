"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeftRight, Check, ChevronsUpDown, Loader2, XCircle } from "lucide-react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  pharmacyService,
  type PharmacyLocationOption,
  type PharmacyStockBalance,
} from "@/services/pharmacy.service";
import {
  buildPharmacyTransferPlan,
  type PharmacyTransferMedicine,
} from "./pharmacy-transfer.helpers";

const transferSchema = z.object({
  destinationPharmacyIds: z
    .array(z.string().uuid())
    .min(1, "Select at least one pharmacy"),
  quantity: z.coerce
    .number({ error: "Enter a quantity" })
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be greater than zero"),
});

type TransferFormInput = z.input<typeof transferSchema>;
type TransferFormValues = z.output<typeof transferSchema>;

type PharmacyTransferMode = "warehouse-to-pharmacy" | "pharmacy-to-pharmacy";

interface PharmacyTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: PharmacyTransferMode;
  medicines: PharmacyTransferMedicine[];
  sourcePharmacyId?: string;
  sourcePharmacyName?: string;
  excludedPharmacyIds?: string[];
  onTransferred?: () => void | Promise<void>;
}

function transferErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Failed to transfer stock";
}

function selectedSummary(
  destinations: PharmacyLocationOption[],
  selectedIds: string[],
) {
  if (!selectedIds.length) {
    return "Select pharmacies";
  }
  const labels = selectedIds
    .map((id) => destinations.find((destination) => destination.id === id)?.name)
    .filter(Boolean);
  if (labels.length <= 2) {
    return labels.join(", ");
  }
  return `${labels.length} pharmacies selected`;
}

function TransferSummaryCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

export function PharmacyTransferDialog({
  open,
  onOpenChange,
  mode,
  medicines,
  sourcePharmacyId,
  sourcePharmacyName,
  excludedPharmacyIds = [],
  onTransferred,
}: PharmacyTransferDialogProps) {
  const [pharmacies, setPharmacies] = useState<PharmacyLocationOption[]>([]);
  const [balances, setBalances] = useState<PharmacyStockBalance[]>([]);
  const [loading, setLoading] = useState(false);
  const [pharmacySelectOpen, setPharmacySelectOpen] = useState(false);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<TransferFormInput, undefined, TransferFormValues>({
    resolver: zodResolver(transferSchema),
    defaultValues: {
      destinationPharmacyIds: [],
      quantity: 1,
    },
  });

  const selectedDestinationIds = watch("destinationPharmacyIds");
  const quantity = Number(watch("quantity") || 0);
  const unavailablePharmacyIds = useMemo(
    () => new Set([sourcePharmacyId, ...excludedPharmacyIds].filter(Boolean)),
    [excludedPharmacyIds, sourcePharmacyId],
  );
  const destinationOptions = useMemo(
    () =>
      pharmacies.filter((pharmacy) => !unavailablePharmacyIds.has(pharmacy.id)),
    [pharmacies, unavailablePharmacyIds],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    reset({ destinationPharmacyIds: [], quantity: 1 });

    const load = async () => {
      try {
        setLoading(true);
        const [pharmacyOptions, balanceGroups] = await Promise.all([
          pharmacyService.listPharmacyOptions(),
          Promise.all(
            medicines.map((medicine) =>
              pharmacyService.listStockBalances({ medicineId: medicine.id }),
            ),
          ),
        ]);
        if (cancelled) {
          return;
        }
        setPharmacies(pharmacyOptions);
        setBalances(balanceGroups.flat());
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load transfer details",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [medicines, open, reset]);

  const transferPlan = useMemo(
    () =>
      buildPharmacyTransferPlan({
        sourceMode: mode === "pharmacy-to-pharmacy" ? "pharmacy" : "warehouse",
        medicines,
        destinations: destinationOptions,
        balances,
        destinationPharmacyIds: selectedDestinationIds,
        quantity,
        sourcePharmacyId,
      }),
    [
      balances,
      destinationOptions,
      medicines,
      mode,
      quantity,
      selectedDestinationIds,
      sourcePharmacyId,
    ],
  );

  const toggleDestination = (pharmacyId: string) => {
    const selected = new Set(selectedDestinationIds);
    if (selected.has(pharmacyId)) {
      selected.delete(pharmacyId);
    } else {
      selected.add(pharmacyId);
    }
    setValue("destinationPharmacyIds", Array.from(selected), {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  };

  const onSubmit = async (values: TransferFormValues) => {
    const plan = buildPharmacyTransferPlan({
      sourceMode: mode === "pharmacy-to-pharmacy" ? "pharmacy" : "warehouse",
      medicines,
      destinations: destinationOptions,
      balances,
      destinationPharmacyIds: values.destinationPharmacyIds,
      quantity: values.quantity,
      sourcePharmacyId,
    });

    if (!plan.validTransfers.length) {
      setError("quantity", {
        type: "manual",
        message: "No selected stock can be transferred with this quantity.",
      });
      return;
    }

    const results = await Promise.allSettled(
      plan.validTransfers.map((transfer) =>
        pharmacyService.transferStockToPharmacy({
          medicineId: transfer.medicineId,
          destinationPharmacyId: transfer.destinationPharmacyId,
          quantity: transfer.quantity,
          ...(mode === "pharmacy-to-pharmacy" && transfer.sourcePharmacyId
            ? { sourcePharmacyId: transfer.sourcePharmacyId }
            : {}),
          reason:
            mode === "pharmacy-to-pharmacy"
              ? `Pharmacy to pharmacy transfer${sourcePharmacyName ? ` from ${sourcePharmacyName}` : ""}`
              : "Warehouse to pharmacy transfer",
        }),
      ),
    );

    const successCount = results.filter(
      (result) => result.status === "fulfilled",
    ).length;
    const failedResults = results.filter(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );

    if (failedResults.length) {
      const message = transferErrorMessage(failedResults[0].reason);
      const lower = message.toLowerCase();
      if (lower.includes("quantity") || lower.includes("stock")) {
        setError("quantity", { type: "server", message });
      } else if (lower.includes("pharmacy") || lower.includes("destination")) {
        setError("destinationPharmacyIds", { type: "server", message });
      } else {
        setError("root", { type: "server", message });
      }
      toast.error(
        `${failedResults.length} transfer${failedResults.length === 1 ? "" : "s"} failed`,
      );
    }

    if (successCount) {
      toast.success(
        `${successCount} transfer${successCount === 1 ? "" : "s"} completed`,
      );
      await onTransferred?.();
      onOpenChange(false);
    }
  };

  const title =
    mode === "pharmacy-to-pharmacy"
      ? "Transfer Pharmacy Stock"
      : "Transfer Medicines";
  const description =
    mode === "pharmacy-to-pharmacy"
      ? "Move selected pharmacy stock to one or more pharmacies."
      : "Move selected medicines from the linked warehouse to one or more pharmacies.";
  const validCount = transferPlan.validTransfers.length;
  const rejectedCount = transferPlan.rejectedTransfers.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[640px] bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5" />
              {title}
            </DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  Selected Medicines
                </p>
                <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                  {medicines.length} medicine{medicines.length === 1 ? "" : "s"} selected for transfer.
                </p>
              </div>
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400">
                {medicines.length}
              </Badge>
            </div>
            <ScrollArea className="mt-3 max-h-28 rounded-md border border-gray-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex flex-wrap gap-2 pr-2">
                {medicines.map((medicine) => (
                  <Badge
                    key={medicine.id}
                    variant="outline"
                    className="text-[0.625rem] px-1.5 py-0 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                  >
                    {medicine.name}
                  </Badge>
                ))}
              </div>
            </ScrollArea>
          </div>

          <div className="grid gap-4 md:grid-cols-[1fr_160px]">
            <div>
              <Label className="mb-2 block text-xs font-medium">
                Destination pharmacies <span className="text-red-500">*</span>
              </Label>
              <Popover open={pharmacySelectOpen} onOpenChange={setPharmacySelectOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 w-full justify-between border-gray-200 text-left font-normal dark:border-zinc-800"
                    disabled={loading}
                    aria-invalid={Boolean(errors.destinationPharmacyIds)}
                  >
                    <span className="truncate">
                      {selectedSummary(destinationOptions, selectedDestinationIds)}
                    </span>
                    <ChevronsUpDown className="h-4 w-4 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[320px] p-0 bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
                  <Command>
                    <CommandInput placeholder="Search pharmacies..." />
                    <CommandList>
                      <CommandEmpty>No pharmacies found.</CommandEmpty>
                      <CommandGroup>
                        {destinationOptions.map((pharmacy) => (
                          <CommandItem
                            key={pharmacy.id}
                            value={`${pharmacy.name} ${pharmacy.code}`}
                            onSelect={() => toggleDestination(pharmacy.id)}
                            className="text-sm"
                          >
                            <Checkbox
                              checked={selectedDestinationIds.includes(pharmacy.id)}
                              className="mr-1"
                              aria-label={`Select ${pharmacy.name}`}
                            />
                            <span className="flex-1 truncate">{pharmacy.name}</span>
                            {selectedDestinationIds.includes(pharmacy.id) ? (
                              <Check className="h-4 w-4 text-[var(--brand-primary)]" />
                            ) : null}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
              {errors.destinationPharmacyIds?.message ? (
                <p className="mt-1 text-xs text-red-500">
                  {errors.destinationPharmacyIds.message}
                </p>
              ) : null}
              {selectedDestinationIds.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selectedDestinationIds.map((id) => {
                    const pharmacy = destinationOptions.find(
                      (destination) => destination.id === id,
                    );
                    if (!pharmacy) {
                      return null;
                    }
                    return (
                      <Badge
                        key={id}
                        variant="outline"
                        className="border-gray-200 text-[0.6875rem] dark:border-zinc-700"
                      >
                        {pharmacy.name}
                      </Badge>
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div>
              <Label className="mb-2 block text-xs font-medium">
                Quantity <span className="text-red-500">*</span>
              </Label>
              <Input
                type="number"
                min={1}
                step={1}
                aria-invalid={Boolean(errors.quantity)}
                {...register("quantity")}
              />
              {errors.quantity?.message ? (
                <p className="mt-1 text-xs text-red-500">
                  {errors.quantity.message}
                </p>
              ) : null}
            </div>
          </div>

          {!loading && selectedDestinationIds.length > 0 && quantity > 0 ? (
            <div className="rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
              <div className="grid grid-cols-2 gap-3">
                <TransferSummaryCard
                  label="Transferable"
                  value={validCount}
                  color="#10b981"
                />
                <TransferSummaryCard
                  label="Blocked"
                  value={rejectedCount}
                  color={rejectedCount ? "#ef4444" : undefined}
                />
              </div>

              {rejectedCount ? (
                <div className="mt-4 rounded-md bg-red-50 p-3 dark:bg-red-950/30">
                  <div className="mb-2 flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
                    <XCircle className="h-4 w-4" />
                    <span style={{ fontWeight: 600 }}>
                      Some stock cannot be transferred
                    </span>
                  </div>
                  <ScrollArea className="max-h-32">
                    <div className="space-y-2 pr-2">
                      {transferPlan.rejectedTransfers.map((item) => (
                        <div
                          key={`${item.medicineId}-${item.destinationPharmacyId}`}
                          className="rounded-md bg-white/70 px-3 py-2 text-xs text-red-700 dark:bg-black/20 dark:text-red-300"
                        >
                          <span style={{ fontWeight: 600 }}>
                            {item.medicineName}
                          </span>{" "}
                          to {item.destinationPharmacyName}: {item.reason}
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                  {validCount ? (
                    <p className="mt-2 text-xs text-red-700 dark:text-red-300">
                      Transfer remaining will continue with valid selections only.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {errors.root?.message ? (
            <p className="text-xs text-red-500">{errors.root.message}</p>
          ) : null}

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={loading || isSubmitting || medicines.length === 0}
            >
              {isSubmitting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <ArrowLeftRight className="mr-2 h-4 w-4" />
              )}
              {rejectedCount && validCount ? "Transfer Remaining" : "Transfer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
