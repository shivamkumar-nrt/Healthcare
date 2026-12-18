"use client";

import { useEffect, useMemo, useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Printer, QrCode, Search, Trash2 } from "lucide-react";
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
import {
  bloodBankInventoryService,
  type BloodBankStorageLocation,
} from "@/services/blood-bank-inventory.service";
import {
  bloodBankUnitsService,
  type BloodBankProcessResult,
  type BloodBankUnit,
} from "@/services/blood-bank-units.service";
import { bloodBankQrService } from "@/services/blood-bank-qr.service";
import {
  BloodBankErrorBanner,
  BloodGroupBadge,
  RequiredMark,
  useBloodBankCan,
} from "./blood-bank-ui";
import { buildListQuery, formatDateTime, mapServerErrorToField } from "./blood-bank.helpers";
import { INVENTORY_PERMISSIONS } from "./inventory.helpers";
import {
  buildProcessUnitSchema,
  describeShelfLife,
  MAX_COMPONENTS_PER_UNIT,
  toProcessPayload,
  type ComponentMasterOption,
  type ProcessUnitFormValues,
} from "./inventory.validation";

const NO_LOCATION = "__none__";
const EMPTY_ROW = { componentCode: "", volumeMl: "", storageLocationId: "" };

// Mounted only while open, so every session starts from a clean form.
interface ProcessDialogProps {
  initialUnitId?: string | null;
  onClose: () => void;
  onProcessed: () => void;
  onOpenComponent: (componentId: string) => void;
}

export function BloodBankInventoryProcessDialog({
  initialUnitId,
  onClose,
  onProcessed,
  onOpenComponent,
}: ProcessDialogProps) {
  const can = useBloodBankCan();
  const canReadMasters = can(INVENTORY_PERMISSIONS.settingsRead);
  const canReadStorage = can(INVENTORY_PERMISSIONS.storageRead);
  const canPrint = can(INVENTORY_PERMISSIONS.qrCreate);

  const [masters, setMasters] = useState<ComponentMasterOption[]>([]);
  const [mastersLoading, setMastersLoading] = useState(canReadMasters);
  const [unit, setUnit] = useState<BloodBankUnit | null>(null);
  const [unitSearch, setUnitSearch] = useState("");
  const [unitResults, setUnitResults] = useState<BloodBankUnit[]>([]);
  const [searching, setSearching] = useState(false);
  const [locationState, setLocationState] = useState<{
    bankId: string;
    list: BloodBankStorageLocation[];
  } | null>(null);
  const [rootError, setRootError] = useState<string | null>(null);
  const [result, setResult] = useState<BloodBankProcessResult | null>(null);

  const schema = useMemo(() => buildProcessUnitSchema(masters), [masters]);
  const form = useForm<ProcessUnitFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { unitId: initialUnitId ?? "", components: [EMPTY_ROW] },
  });
  const {
    control,
    register,
    handleSubmit,
    setValue,
    setFocus,
    formState: { errors, isSubmitting },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "components" });
  const watched = useWatch({ control, name: "components" });

  useEffect(() => {
    if (!canReadMasters) return;
    let cancelled = false;
    bloodBankInventoryService
      .listComponentMasters()
      .then((options) => {
        if (!cancelled) setMasters(options);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Failed to load component types");
        }
      })
      .finally(() => {
        if (!cancelled) setMastersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canReadMasters]);

  useEffect(() => {
    if (!initialUnitId) return;
    let cancelled = false;
    bloodBankUnitsService
      .get(initialUnitId)
      .then((loaded) => {
        if (!cancelled) setUnit(loaded);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : "Failed to load the unit");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialUnitId]);

  // Released units only: the server refuses anything else, so do not offer it.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      bloodBankUnitsService
        .list(
          buildListQuery({
            limit: 8,
            search: unitSearch,
            sortBy: "collectedAt:DESC",
            filters: { status: "RELEASED" },
          }),
        )
        .then((response) => {
          if (!cancelled) setUnitResults(response.data);
        })
        .catch((error: unknown) => {
          if (!cancelled) {
            toast.error(error instanceof Error ? error.message : "Failed to search units");
          }
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [unitSearch]);

  useEffect(() => {
    if (!unit || !canReadStorage) return;
    let cancelled = false;
    const bankId = unit.bloodBankId;
    bloodBankInventoryService
      .listActiveStorageLocations(bankId)
      .then((response) => {
        if (!cancelled) setLocationState({ bankId, list: response.data });
      })
      .catch(() => {
        if (!cancelled) setLocationState({ bankId, list: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [unit, canReadStorage]);

  // Never offer locations that belong to a previously selected unit's bank.
  const locations =
    unit && locationState?.bankId === unit.bloodBankId ? locationState.list : [];

  const chooseUnit = (selected: BloodBankUnit) => {
    setUnit(selected);
    setValue("unitId", selected.id, { shouldValidate: true });
  };

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const processed = await bloodBankUnitsService.processUnit(toProcessPayload(values));
        toast.success(`Unit ${processed.unitNumber} processed into ${processed.components.length} component(s)`);
        setResult(processed);
        onProcessed();
      } catch (error) {
        setRootError(mapServerErrorToField(error, [] as const).message);
      }
    },
    (invalid) => {
      if (invalid.unitId) return;
      const index = invalid.components?.findIndex?.((entry) => entry?.componentCode);
      if (typeof index === "number" && index >= 0) {
        setFocus(`components.${index}.componentCode`);
      }
    },
  );

  const usedCodes = new Set(watched.map((row) => row.componentCode).filter(Boolean));

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Unit {result.unitNumber} processed</DialogTitle>
              <DialogDescription>
                {result.components.length} component(s) were created and added to stock.
              </DialogDescription>
            </DialogHeader>
            <ul className="divide-y divide-gray-200 dark:divide-zinc-800 rounded-lg border border-gray-200 dark:border-zinc-800">
              {result.components.map((component) => (
                <li key={component.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <div>
                    <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      {component.componentNumber}
                    </div>
                    <div className="text-xs text-gray-500 dark:text-zinc-400">
                      {component.componentCode} · expires {formatDateTime(component.expiresAt)}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="outline" onClick={() => onOpenComponent(component.id)}>
                      <QrCode className="w-3.5 h-3.5 mr-1.5" /> View
                    </Button>
                    {canPrint ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => bloodBankQrService.openComponentLabelPdf(component.id)}
                      >
                        <Printer className="w-3.5 h-3.5 mr-1.5" /> Label
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <DialogFooter>
              <Button onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="space-y-5">
            <DialogHeader>
              <DialogTitle>Process unit into components</DialogTitle>
              <DialogDescription>
                Pick a released unit and add 1 to {MAX_COMPONENTS_PER_UNIT} components. Expiry is set
                from each component&apos;s configured shelf life.
              </DialogDescription>
            </DialogHeader>
            {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
            {!canReadMasters ? (
              <BloodBankErrorBanner message="You need access to Blood Bank settings to load the component types." />
            ) : null}

            <div className="space-y-2">
              <Label className="text-xs">
                Released unit <RequiredMark />
              </Label>
              {unit ? (
                <div className="flex items-center justify-between rounded-lg border border-gray-200 dark:border-zinc-800 px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="text-sm" style={{ fontWeight: 600 }}>{unit.unitNumber}</span>
                    <BloodGroupBadge group={unit.bloodGroup} />
                    <span className="text-xs text-gray-500">{formatDateTime(unit.collectedAt)}</span>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setUnit(null);
                      setValue("unitId", "");
                    }}
                  >
                    Change
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input
                      value={unitSearch}
                      onChange={(event) => setUnitSearch(event.target.value)}
                      placeholder="Search released units by unit number..."
                      aria-label="Search released units"
                      className="pl-9 h-9 text-sm"
                      maxLength={60}
                    />
                  </div>
                  <div className="max-h-40 overflow-y-auto rounded-lg border border-gray-200 dark:border-zinc-800">
                    {searching ? (
                      <div className="px-3 py-2 text-xs text-gray-500">Searching...</div>
                    ) : unitResults.length === 0 ? (
                      <div className="px-3 py-2 text-xs text-gray-500">No released units found.</div>
                    ) : (
                      unitResults.map((candidate) => (
                        <button
                          type="button"
                          key={candidate.id}
                          onClick={() => chooseUnit(candidate)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-gray-50 dark:hover:bg-zinc-900"
                        >
                          <span className="text-sm" style={{ fontWeight: 600 }}>{candidate.unitNumber}</span>
                          <span className="flex items-center gap-2">
                            <BloodGroupBadge group={candidate.bloodGroup} />
                            <span className="text-xs text-gray-500">{formatDateTime(candidate.collectedAt)}</span>
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
              {errors.unitId ? <p className="text-xs text-red-600">{errors.unitId.message}</p> : null}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-xs">
                  Components ({fields.length}/{MAX_COMPONENTS_PER_UNIT}) <RequiredMark />
                </Label>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={fields.length >= MAX_COMPONENTS_PER_UNIT}
                  onClick={() => append(EMPTY_ROW)}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" /> Add component
                </Button>
              </div>
              {typeof errors.components?.message === "string" ? (
                <p className="text-xs text-red-600">{errors.components.message}</p>
              ) : null}
              {errors.components?.root?.message ? (
                <p className="text-xs text-red-600">{errors.components.root.message}</p>
              ) : null}

              {fields.map((field, index) => {
                const rowErrors = errors.components?.[index];
                const selectedCode = watched[index]?.componentCode ?? "";
                const selectedMaster = masters.find((m) => m.code === selectedCode);
                return (
                  <div
                    key={field.id}
                    className="grid gap-3 rounded-lg border border-gray-200 dark:border-zinc-800 p-3 md:grid-cols-[1.4fr_0.8fr_1fr_auto]"
                  >
                    <div className="space-y-1">
                      <Label className="text-[0.625rem] text-gray-500">Component</Label>
                      <Select
                        value={selectedCode}
                        onValueChange={(value) =>
                          setValue(`components.${index}.componentCode`, value, { shouldValidate: true })
                        }
                        disabled={mastersLoading || !canReadMasters}
                      >
                        <SelectTrigger
                          className="h-9 text-sm w-full"
                          aria-invalid={Boolean(rowErrors?.componentCode)}
                        >
                          <SelectValue placeholder={mastersLoading ? "Loading..." : "Select component"} />
                        </SelectTrigger>
                        <SelectContent>
                          {masters.map((master) => (
                            <SelectItem
                              key={master.code}
                              value={master.code}
                              disabled={
                                master.shelfLifeHours === null ||
                                (usedCodes.has(master.code) && master.code !== selectedCode)
                              }
                            >
                              {master.name} ({master.code})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {selectedMaster ? (
                        <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                          {describeShelfLife(selectedMaster)}
                        </p>
                      ) : null}
                      {rowErrors?.componentCode ? (
                        <p className="text-xs text-red-600">{rowErrors.componentCode.message}</p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[0.625rem] text-gray-500">Volume (mL)</Label>
                      <Input
                        inputMode="numeric"
                        className="h-9 text-sm"
                        aria-invalid={Boolean(rowErrors?.volumeMl)}
                        {...register(`components.${index}.volumeMl`)}
                      />
                      {rowErrors?.volumeMl ? (
                        <p className="text-xs text-red-600">{rowErrors.volumeMl.message}</p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[0.625rem] text-gray-500">Storage location</Label>
                      <Select
                        value={watched[index]?.storageLocationId || NO_LOCATION}
                        onValueChange={(value) =>
                          setValue(`components.${index}.storageLocationId`, value === NO_LOCATION ? "" : value)
                        }
                        disabled={!unit || !canReadStorage}
                      >
                        <SelectTrigger className="h-9 text-sm w-full">
                          <SelectValue placeholder="None" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_LOCATION}>None</SelectItem>
                          {locations.map((location) => (
                            <SelectItem key={location.id} value={location.id}>
                              {location.name} ({location.code})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-9 w-9 p-0 text-red-600"
                        aria-label="Remove component"
                        disabled={fields.length === 1}
                        onClick={() => remove(index)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
              {masters.some((master) => master.shelfLifeHours === null) ? (
                <p className="text-xs text-amber-700 dark:text-amber-400">
                  Components without a configured shelf life are disabled:{" "}
                  {masters
                    .filter((master) => master.shelfLifeHours === null)
                    .map((master) => master.name)
                    .join(", ")}
                  .
                </p>
              ) : null}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting || mastersLoading}>
                {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Process unit
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
