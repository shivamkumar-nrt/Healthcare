"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Plus, Upload } from "lucide-react";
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
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import {
  portalDocumentErrorField,
  portalDocumentSchema,
  type PortalDocumentFormValues,
} from "@/components/tenant/features/patient-portal/portal-document.validation";
import { uploadPatientPortalDocument } from "@/services/patient-portal.service";

/**
 * "Add" on the profile's Documents card: the patient files a document of their
 * own (a scan, an old report, an ID) with one of their clinics. Laid out like
 * the "Upload a lab report" dialog.
 */
export function PortalDocumentUpload() {
  const { portalData, refresh } = usePatientPortalData();
  const clinics = portalData.clinics;
  const onlyClinicId = clinics.length === 1 ? clinics[0].id : "";
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PortalDocumentFormValues>({
    resolver: zodResolver(portalDocumentSchema),
    defaultValues: { tenantId: onlyClinicId, title: "" },
  });

  // Not registered at any clinic: there is nowhere to file it.
  if (clinics.length === 0) {
    return null;
  }

  const close = () => {
    if (isSubmitting) return;
    setFiles([]);
    setFileError(null);
    reset({ tenantId: onlyClinicId, title: "" });
    setOpen(false);
  };

  const onSubmit = async (values: PortalDocumentFormValues) => {
    if (files.length === 0) {
      setFileError("Choose the document to upload");
      return;
    }
    try {
      await uploadPatientPortalDocument({
        tenantId: values.tenantId,
        title: values.title,
        file: files[0],
      });
      toast.success("Document added to your profile.");
      void refresh();
      close();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not upload the document";
      const field = portalDocumentErrorField(message);
      if (field === "tenantId") {
        setError("tenantId", { type: "server", message });
      } else if (field === "file") {
        setFileError(message);
      } else {
        toast.error(message);
      }
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          // The clinic list may have loaded after the form was created.
          reset({ tenantId: onlyClinicId, title: "" });
          setOpen(true);
        }}
        className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[0.75rem] text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
        style={{ fontWeight: 600 }}
      >
        <Plus className="h-3.5 w-3.5" /> Add
      </button>

      <Dialog open={open} onOpenChange={(next) => (!next ? close() : undefined)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add a document</DialogTitle>
            <DialogDescription>
              A PDF or photo for your record. Your clinic can see it, and you
              can delete it later.
            </DialogDescription>
          </DialogHeader>
          <form
            id="portal-document"
            className="space-y-4"
            onSubmit={handleSubmit(onSubmit)}
          >
            {clinics.length > 1 ? (
              <div className="space-y-1.5">
                <Label htmlFor="portal-document-clinic" className="text-xs">
                  Clinic
                </Label>
                <select
                  id="portal-document-clinic"
                  {...register("tenantId")}
                  className="h-9 w-full rounded-md border border-gray-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                  disabled={isSubmitting}
                >
                  <option value="">Choose your clinic</option>
                  {clinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>
                      {clinic.name}
                    </option>
                  ))}
                </select>
                {errors.tenantId ? (
                  <p className="text-xs text-red-600">{errors.tenantId.message}</p>
                ) : null}
              </div>
            ) : errors.tenantId ? (
              <p className="text-xs text-red-600">{errors.tenantId.message}</p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="portal-document-title" className="text-xs">
                Title
              </Label>
              <Input
                id="portal-document-title"
                placeholder="e.g. Old blood test report"
                {...register("title")}
                disabled={isSubmitting}
              />
              {errors.title ? (
                <p className="text-xs text-red-600">{errors.title.message}</p>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <PatientDocumentsField
                files={files}
                onChange={(next) => {
                  setFiles(next.slice(-1));
                  if (next.length > 0) setFileError(null);
                }}
                disabled={isSubmitting}
              />
              {fileError ? <p className="text-xs text-red-600">{fileError}</p> : null}
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="portal-document" disabled={isSubmitting}>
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
    </>
  );
}
