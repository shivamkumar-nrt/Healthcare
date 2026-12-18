"use client";

import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Download,
  FileSpreadsheet,
  Loader2,
  RotateCcw,
  Upload,
} from "lucide-react";
import { z } from "zod";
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

export type SimpleImportResult = {
  createdCount: number;
  updatedCount: number;
  successCount: number;
  failureCount: number;
  rowErrors: Array<{ row: number; message: string }>;
};

type ImportFormValues = {
  file: File;
};

const importSchema = z.object({
  file: z
    .custom<File>((value) => value instanceof File, "Import file is required")
    .refine(
      (file) => /\.(csv|xlsx|xls)$/i.test(file.name),
      "Accepted formats: .csv, .xlsx, .xls",
    ),
});

interface SimpleImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  importLabel: string;
  onDownloadTemplate: (format: "csv" | "xlsx") => Promise<void>;
  onImport: (file: File) => Promise<SimpleImportResult>;
  onImported: () => Promise<void> | void;
}

export function SimpleImportDialog({
  open,
  onOpenChange,
  title,
  description,
  importLabel,
  onDownloadTemplate,
  onImport,
  onImported,
}: SimpleImportDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [result, setResult] = useState<SimpleImportResult | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<
    "csv" | "xlsx" | null
  >(null);
  const {
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ImportFormValues>({
    resolver: zodResolver(importSchema),
  });

  const selectedFile = watch("file");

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
      await onDownloadTemplate(format);
      toast.success(
        format === "csv"
          ? "CSV import template downloaded"
          : "Excel import template downloaded",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to download template",
      );
    } finally {
      setDownloadingFormat(null);
    }
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      const importResult = await onImport(values.file);
      setResult(importResult);
      await onImported();
      toast.success(
        `Import finished: ${importResult.createdCount} created, ${importResult.updatedCount} updated`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed";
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
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              Template
            </p>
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

          <div>
            <Label className="mb-2 block text-xs font-medium">
              Import File <span className="text-red-500">*</span>
            </Label>
            <input
              ref={fileInputRef}
              type="file"
              className="sr-only"
              accept=".csv,.xlsx,.xls"
              onChange={(event) => {
                const file = event.target.files?.[0];
                setValue("file", file as File, {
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
                  <p className="truncate text-sm" title={selectedFile?.name}>
                    {selectedFile?.name ?? "No file chosen"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    Accepted formats: `.csv`, `.xlsx`, `.xls`
                  </p>
                </div>
              </div>
            </div>
            {errors.file?.message ? (
              <p className="mt-1 text-xs text-red-500">
                {errors.file.message}
              </p>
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
                <div className="mt-4 max-h-40 space-y-2 overflow-y-auto pr-1">
                  {result.rowErrors.map((rowError) => (
                    <div
                      key={`${rowError.row}-${rowError.message}`}
                      className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300"
                    >
                      Row {rowError.row}: {rowError.message}
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <DialogFooter className="gap-2">
            {result ? (
              <Button type="button" variant="outline" onClick={resetDialogState}>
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
              {isSubmitting ? "Importing..." : importLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-gray-200 px-3 py-2 text-center dark:border-zinc-800">
      <p className="text-lg font-semibold">{value}</p>
      <p className="text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
        {label}
      </p>
    </div>
  );
}
