"use client";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Download, FileSpreadsheet, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MedicineImportFormValues,
  MEDICINE_IMPORT_ACCEPT,
  medicineImportSchema,
} from "@/components/tenant/features/pharmacy/medicine-import.helpers";
import {
  MedicineImportResult,
  PharmacyPosSettings,
  PharmacyWarehouseOption,
  pharmacyService,
} from "@/services/pharmacy.service";

interface MedicineImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: () => Promise<void> | void;
}

export function MedicineImportDialog({
  open,
  onOpenChange,
  onImported,
}: MedicineImportDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [result, setResult] = useState<MedicineImportResult | null>(null);
  const [posSettings, setPosSettings] = useState<PharmacyPosSettings | null>(null);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);
  const [downloadingFormat, setDownloadingFormat] = useState<"csv" | "xlsx" | null>(null);
  const {
    handleSubmit,
    setError,
    setValue,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<MedicineImportFormValues>({
    resolver: zodResolver(medicineImportSchema),
  });

  const selectedFile = watch("file");
  const selectedWarehouseId = watch("warehouseId");

  useEffect(() => {
    if (!open) {
      return;
    }

    let active = true;
    const loadWarehouses = async () => {
      try {
        const [settingsResponse, warehouseOptions] = await Promise.all([
          pharmacyService.getPosSettings(),
          pharmacyService.listWarehouseOptions(),
        ]);
        if (!active) return;
        setPosSettings(settingsResponse);
        setWarehouses(warehouseOptions);
        if (settingsResponse.stockSupplyMode === "godown") {
          setValue(
            "warehouseId",
            settingsResponse.defaultWarehouseId ||
              warehouseOptions.find((warehouse) => warehouse.isDefault)?.id ||
              warehouseOptions[0]?.id ||
              "",
            { shouldDirty: false, shouldValidate: true },
          );
        }
      } catch (error) {
        if (!active) return;
        toast.error(error instanceof Error ? error.message : "Failed to load warehouses");
      }
    };

    void loadWarehouses();
    return () => {
      active = false;
    };
  }, [open, setValue]);

  const resetDialogState = () => {
    reset();
    setResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetDialogState();
    }
    onOpenChange(nextOpen);
  };

  const handleTemplateDownload = async (format: "csv" | "xlsx") => {
    try {
      setDownloadingFormat(format);
      await pharmacyService.downloadMedicineImportTemplate(format);
      toast.success(
        format === "csv"
          ? "CSV import template downloaded"
          : "Excel import template downloaded",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to download import template",
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      if (posSettings?.stockSupplyMode === "godown" && !values.warehouseId) {
        setError("warehouseId", {
          type: "manual",
          message: "Select a receiving godown",
        });
        return;
      }
      const importResult = await pharmacyService.importMedicines(
        values.file as File,
        posSettings?.stockSupplyMode === "godown" ? values.warehouseId : undefined,
      );
      setResult(importResult);
      await onImported();
      toast.success(
        `Import finished: ${importResult.createdCount} created, ${importResult.updatedCount} updated`,
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to import medicines";
      setError("file", { type: "server", message });
      toast.error(message);
    }
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5" />
            Import Medicines
          </DialogTitle>
          <DialogDescription>
            Upload a CSV or Excel file to create new medicines or update existing
            medicines by name, strength, pack size, and batch number.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              Before you upload
            </p>
            <ul className="mt-2 space-y-1 text-xs text-gray-600 dark:text-zinc-400">
              <li>Use the template so column names match the backend import rules.</li>
              <li>Existing medicines are updated when identity matches exactly.</li>
              <li>Imported stock is received into the selected godown, or into the hub / default pharmacy when the clinic does not run godowns.</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTemplateDownload("csv")}
                disabled={downloadingFormat !== null}
              >
                {downloadingFormat === "csv" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Download className="mr-2 h-4 w-4" />
                )}
                Download CSV Template
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleTemplateDownload("xlsx")}
                disabled={downloadingFormat !== null}
              >
                {downloadingFormat === "xlsx" ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <FileSpreadsheet className="mr-2 h-4 w-4" />
                )}
                Download Excel Template
              </Button>
            </div>
          </div>

          <form onSubmit={onSubmit} className="space-y-4">
            {posSettings?.stockSupplyMode === "godown" ? (
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Receiving Godown <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={selectedWarehouseId || ""}
                  onValueChange={(value) =>
                    setValue("warehouseId", value, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  disabled={isSubmitting}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select godown" />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((warehouse) => (
                      <SelectItem key={warehouse.id} value={warehouse.id}>
                        {warehouse.name}
                        {warehouse.isDefault ? " (Default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.warehouseId?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.warehouseId.message}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div>
              <Label
                htmlFor="medicine-import-file-input"
                className="mb-2 block text-xs font-medium text-gray-900 dark:text-white"
              >
                Import File <span className="text-red-500">*</span>
              </Label>
              <input
                id="medicine-import-file-input"
                ref={fileInputRef}
                type="file"
                className="sr-only"
                accept={MEDICINE_IMPORT_ACCEPT}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) {
                    setValue("file", undefined as never, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    return;
                  }

                  setValue("file", file as never, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                }}
              />
              <div className="rounded-md border border-gray-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isSubmitting}
                  >
                    Choose File
                  </Button>
                  <div className="min-w-0">
                    <p className="truncate text-sm text-gray-900 dark:text-white">
                      {selectedFile?.name ?? "No file chosen"}
                    </p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                      Accepted formats: `.csv`, `.xlsx`, `.xls`
                    </p>
                  </div>
                </div>
              </div>
              {selectedFile?.name ? (
                <p className="mt-1 text-xs text-gray-600 dark:text-zinc-300">
                  Selected: {selectedFile.name}
                </p>
              ) : null}
              {errors.file?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.file.message}</p>
              ) : null}
            </div>

            {result ? (
              <div className="rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <SummaryCard label="Created" value={result.createdCount} />
                  <SummaryCard label="Updated" value={result.updatedCount} />
                  <SummaryCard label="Succeeded" value={result.successCount} />
                  <SummaryCard label="Failed" value={result.failureCount} />
                </div>

                {result.rowErrors.length ? (
                  <div className="mt-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-zinc-400">
                      Row Errors
                    </p>
                    <div className="mt-2 max-h-40 space-y-2 overflow-y-auto pr-1">
                      {result.rowErrors.map((rowError) => (
                        <div
                          key={`${rowError.row}-${rowError.message}`}
                          className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300"
                        >
                          Row {rowError.row}: {rowError.message}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-green-700 dark:text-green-400">
                    All rows imported successfully.
                  </p>
                )}
              </div>
            ) : null}

            <DialogFooter className="gap-2">
              {result ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetDialogState}
                >
                  <RotateCcw className="mr-2 h-4 w-4" />
                  Import Another File
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isSubmitting}
              >
                Close
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-2 h-4 w-4" />
                )}
                {isSubmitting ? "Importing..." : "Import Medicines"}
              </Button>
            </DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-gray-200 px-3 py-2 text-center dark:border-zinc-800">
      <p className="text-lg font-semibold text-gray-900 dark:text-white">{value}</p>
      <p className="text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
        {label}
      </p>
    </div>
  );
}
