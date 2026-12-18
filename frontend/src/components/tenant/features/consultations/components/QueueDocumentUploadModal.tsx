"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Upload } from "lucide-react";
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
import { PatientDocumentsField } from "@/components/tenant/features/patients/components/PatientDocumentsField";
import { uploadPatientDocument } from "@/services/patient-documents.service";

/** What reception usually has signed at the desk; the first is the default. */
const DOCUMENT_TITLES = [
  "Consent form",
  "Procedure consent",
  "ID proof",
  "Previous report",
] as const;

const uploadSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Give the document a name")
    .max(255, "Keep the name under 255 characters"),
});

type UploadValues = z.infer<typeof uploadSchema>;

/**
 * Upload a signed paper — mainly the consent form — for the patient on a
 * queue card. The files go into the patient's Documents under the name given,
 * filed under this visit, so the doctor finds them with the consultation.
 */
export function QueueDocumentUploadModal({
  open,
  onClose,
  patientId,
  patientName,
  tokenNo,
  appointmentId,
}: {
  open: boolean;
  onClose: () => void;
  patientId: string;
  patientName: string;
  tokenNo: string;
  appointmentId: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [filesError, setFilesError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<UploadValues>({
    resolver: zodResolver(uploadSchema),
    defaultValues: { title: DOCUMENT_TITLES[0] },
  });
  const title = useWatch({ control, name: "title" });

  const close = () => {
    if (isSubmitting) return;
    setFiles([]);
    setFilesError(null);
    reset({ title: DOCUMENT_TITLES[0] });
    onClose();
  };

  const onSubmit = async (values: UploadValues) => {
    if (files.length === 0) {
      setFilesError("Choose at least one file to upload");
      return;
    }
    const failed: File[] = [];
    for (const file of files) {
      try {
        await uploadPatientDocument(patientId, file, {
          title: values.title,
          appointmentId,
        });
      } catch (error) {
        failed.push(file);
        toast.error(
          `${file.name}: ${error instanceof Error ? error.message : "upload failed"}`,
        );
      }
    }
    const uploaded = files.length - failed.length;
    if (uploaded > 0) {
      toast.success(
        `${uploaded} document${uploaded === 1 ? "" : "s"} saved to ${patientName}'s documents`,
      );
    }
    if (failed.length === 0) {
      close();
    } else {
      // Keep only what still needs sending, so a retry does not duplicate.
      setFiles(failed);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload document</DialogTitle>
          <DialogDescription>
            {patientName}
            {tokenNo ? ` · ${tokenNo}` : ""} — saved to the patient&apos;s
            documents for this visit.
          </DialogDescription>
        </DialogHeader>

        <form
          id="queue-document-upload"
          className="space-y-4"
          onSubmit={handleSubmit(onSubmit)}
        >
          <div className="space-y-2">
            <Label htmlFor="queue-document-title" className="text-xs">
              Document name
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {DOCUMENT_TITLES.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() =>
                    setValue("title", option, { shouldValidate: true })
                  }
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    title === option
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-gray-200 text-gray-600 hover:border-primary/50 dark:border-zinc-700 dark:text-zinc-300"
                  }`}
                >
                  {option}
                </button>
              ))}
            </div>
            <Input
              id="queue-document-title"
              {...register("title")}
              aria-invalid={Boolean(errors.title)}
              disabled={isSubmitting}
            />
            {errors.title ? (
              <p className="text-xs text-red-600">{errors.title.message}</p>
            ) : null}
          </div>

          <div className="space-y-2">
            <PatientDocumentsField
              files={files}
              onChange={(next) => {
                setFiles(next);
                if (next.length > 0) setFilesError(null);
              }}
              disabled={isSubmitting}
            />
            {filesError ? (
              <p className="text-xs text-red-600">{filesError}</p>
            ) : null}
          </div>
        </form>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form="queue-document-upload"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="mr-1.5 h-4 w-4" />
            )}
            Upload
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
