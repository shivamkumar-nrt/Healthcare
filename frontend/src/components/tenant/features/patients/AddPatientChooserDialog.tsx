"use client";

import { useRef, useState } from "react";
import {
  ArrowLeft,
  FileText,
  Loader2,
  PencilLine,
  ScanText,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { extractPatientIntakeForm } from "@/services/patients.service";
import type { PatientIntakeScan } from "./patient-intake-scan.helpers";

const INTAKE_FILE_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];
const INTAKE_FILE_MAX_BYTES = 10 * 1024 * 1024;

type Step = "choose" | "upload";

/**
 * "Add Patient" asks how first: from a filled paper intake form, which AI reads
 * into the form, or by typing it in. Either way the same Add Patient form
 * opens — the intake route only pre-fills it, and nothing is saved until staff
 * have checked it and pressed Save.
 */
export function AddPatientChooserDialog({
  open,
  onOpenChange,
  onManual,
  onScanned,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onManual: () => void;
  onScanned: (scan: PatientIntakeScan) => void;
}) {
  const [step, setStep] = useState<Step>("choose");
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const resetState = () => {
    setStep("choose");
    setFile(null);
    setReading(false);
    setError(null);
  };

  const close = (next: boolean) => {
    // A read in flight is not abandoned by a stray Escape.
    if (!next && reading) return;
    onOpenChange(next);
    if (!next) resetState();
  };

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    if (!INTAKE_FILE_TYPES.includes(picked.type)) {
      setError("Choose a PDF, JPG, PNG or WebP file of the filled form.");
      return;
    }
    if (picked.size > INTAKE_FILE_MAX_BYTES) {
      setError("The file must be 10 MB or smaller.");
      return;
    }
    setError(null);
    setFile(picked);
  };

  const read = async () => {
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      const { values } = await extractPatientIntakeForm(file);
      const scanned = file;
      onOpenChange(false);
      resetState();
      onScanned({ values, file: scanned });
    } catch (readError) {
      setError(
        readError instanceof Error
          ? readError.message
          : "Could not read the intake form. Please add the patient manually.",
      );
      setReading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add Patient</DialogTitle>
          <DialogDescription>
            {step === "choose"
              ? "How would you like to add the patient?"
              : "Upload the filled Patient Intake Form. AI reads it and fills the patient form for you to check before saving."}
          </DialogDescription>
        </DialogHeader>

        {step === "choose" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setStep("upload")}
              className="flex flex-col items-start gap-2 rounded-lg border border-gray-200 p-4 text-left transition-colors hover:border-primary/60 hover:bg-primary/5 dark:border-zinc-800"
            >
              <ScanText className="h-5 w-5 text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                Via Intake Form
              </span>
              <span className="text-xs text-gray-600 dark:text-zinc-400">
                Upload the filled paper form. AI fills in the details.
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                close(false);
                onManual();
              }}
              className="flex flex-col items-start gap-2 rounded-lg border border-gray-200 p-4 text-left transition-colors hover:border-primary/60 hover:bg-primary/5 dark:border-zinc-800"
            >
              <PencilLine className="h-5 w-5 text-primary" aria-hidden="true" />
              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                Manually
              </span>
              <span className="text-xs text-gray-600 dark:text-zinc-400">
                Type the patient&apos;s details into the form.
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {file ? (
              <div className="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 dark:border-zinc-800">
                <FileText
                  className="h-4 w-4 shrink-0 text-gray-500"
                  aria-hidden="true"
                />
                <span
                  className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-white"
                  title={file.name}
                >
                  {file.name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={reading}
                  aria-label={`Remove ${file.name}`}
                  onClick={() => setFile(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="flex w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center transition-colors hover:border-primary/60 dark:border-zinc-700 dark:bg-zinc-900"
              >
                <Upload className="h-5 w-5 text-gray-500" aria-hidden="true" />
                <span className="text-sm font-medium text-gray-900 dark:text-white">
                  Choose the filled intake form
                </span>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  PDF, JPG, PNG or WebP, up to 10 MB
                </span>
              </button>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={INTAKE_FILE_TYPES.join(",")}
              className="hidden"
              onChange={(event) => {
                pick(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            {reading ? (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Reading the form… this can take up to a minute.
              </p>
            ) : null}
            {error ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
              >
                <p>{error}</p>
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0 text-red-800 dark:text-red-200"
                  onClick={() => {
                    close(false);
                    onManual();
                  }}
                >
                  Add the patient manually instead
                </Button>
              </div>
            ) : null}
          </div>
        )}

        {step === "upload" ? (
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={reading}
              onClick={() => {
                setStep("choose");
                setFile(null);
                setError(null);
              }}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back
            </Button>
            <Button
              type="button"
              disabled={!file || reading}
              onClick={() => void read()}
            >
              {reading ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <ScanText className="mr-1.5 h-4 w-4" />
              )}
              Read form
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
