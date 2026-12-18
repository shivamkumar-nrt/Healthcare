"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ExternalLink, FileImage, FileText, Loader2, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import {
  IPD_DOCUMENT_SIGNERS,
  ipdAdmissionsService,
  type AdmissionDocument,
  type IpdDocumentSigner,
} from "@/services/ipd-admissions.service";
import { CONSENT_ACCEPT, consentFileProblem, formatFileSize } from "./consent-file";
import { QuickChips } from "./admission-stepper/ui";

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * The signed consent form for an admission: upload a scan or a phone photo,
 * see who signed and who uploaded it, open it, or remove a wrong one. Files
 * are private; opening one goes through the signed-in session.
 */
export function ConsentDocuments({
  admissionId,
  defaultSigner = "Patient",
  defaultSignerName = "",
  canUpload,
  canRemove,
  onChange,
}: {
  admissionId: string;
  /** Pre-fills who signed, from what the admission recorded. */
  defaultSigner?: IpdDocumentSigner;
  defaultSignerName?: string;
  canUpload: boolean;
  canRemove: boolean;
  /** Called after an upload or removal, e.g. to refresh a counter. */
  onChange?: (documents: AdmissionDocument[]) => void;
}) {
  const [documents, setDocuments] = useState<AdmissionDocument[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [picked, setPicked] = useState<File | null>(null);
  const [signedBy, setSignedBy] = useState<IpdDocumentSigner>(defaultSigner);
  const [signerName, setSignerName] = useState(defaultSignerName);
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const list = await ipdAdmissionsService.listConsentDocuments(admissionId);
      setDocuments(list);
      setLoadError(false);
      onChange?.(list);
    } catch {
      setLoadError(true);
    }
    // `onChange` is a notification, not an input to loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const choose = (file: File | undefined) => {
    if (!file) return;
    const problem = consentFileProblem(file);
    if (problem) {
      toast.error(problem);
      return;
    }
    setPicked(file);
    setSignedBy(defaultSigner);
    setSignerName(defaultSignerName);
  };

  const upload = async () => {
    if (!picked) return;
    setIsUploading(true);
    try {
      await ipdAdmissionsService.uploadConsentDocument(admissionId, picked, { signedBy, signerName });
      toast.success("Signed consent uploaded");
      setPicked(null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The upload failed. Please try again.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async (target: AdmissionDocument) => {
    const confirmed = await confirmAction({
      title: `Remove consent document ${target.fileName}?`,
      description:
        "It will no longer show on the admission. The stored file is kept for the hospital's records.",
      confirmLabel: "Remove",
      cancelLabel: "Keep it",
    });
    if (!confirmed) return;
    try {
      await ipdAdmissionsService.deleteConsentDocument(admissionId, target.id);
      toast.success("Document removed");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the document");
    }
  };

  return (
    <div className="space-y-3">
      {documents === null && !loadError && (
        <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading documents...
        </p>
      )}
      {loadError && (
        <p className="text-xs text-red-600 dark:text-red-400">
          Documents could not be loaded.{" "}
          <button type="button" className="underline" onClick={() => void load()}>
            Try again
          </button>
        </p>
      )}

      {documents && documents.length === 0 && !picked && (
        <p className="rounded-lg border border-dashed border-amber-300 bg-amber-50/60 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/20 dark:text-amber-300">
          No signed consent form uploaded yet. Print the admission slip, get it signed, then scan or photograph it and upload it here.
        </p>
      )}

      {documents?.map((doc) => {
        const Icon = doc.mimeType === "application/pdf" ? FileText : FileImage;
        return (
          <div
            key={doc.id}
            className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-black"
          >
            <Icon className="h-5 w-5 shrink-0 text-gray-400" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {doc.fileName}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Signed by {doc.signedBy.toLowerCase()}
                {doc.signerName ? ` (${doc.signerName})` : ""} · {formatFileSize(doc.sizeBytes)} · uploaded{" "}
                {formatWhen(doc.uploadedAt)}
                {doc.uploadedByName ? ` by ${doc.uploadedByName}` : ""}
              </div>
            </div>
            <Button asChild type="button" variant="outline" size="sm">
              <a
                href={ipdAdmissionsService.consentDocumentUrl(admissionId, doc.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> View
              </a>
            </Button>
            {canRemove && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-400 hover:text-red-500"
                aria-label={`Remove ${doc.fileName}`}
                onClick={() => void remove(doc)}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        );
      })}

      {canUpload && (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={CONSENT_ACCEPT}
            className="sr-only"
            aria-label="Signed consent file"
            onChange={(e) => choose(e.target.files?.[0])}
          />
          {!picked ? (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                choose(e.dataTransfer.files?.[0]);
              }}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-dashed border-gray-300 px-4 py-3 dark:border-zinc-700"
            >
              <div className="text-xs text-gray-500 dark:text-zinc-400">
                Drop the signed form here, or choose a file.
                <span className="block text-[0.6875rem] text-gray-400">PDF, JPEG or PNG · up to 8 MB</span>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
                <Upload className="mr-1.5 h-3.5 w-3.5" />
                Upload signed consent
                <Camera className="ml-2 h-3.5 w-3.5 text-gray-400" aria-hidden />
              </Button>
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border-2 bg-white p-3 dark:bg-black" style={{ borderColor: "var(--brand-primary)" }}>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-gray-500" />
                <span className="min-w-0 flex-1 truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {picked.name}
                </span>
                <span className="text-xs text-gray-500">{formatFileSize(picked.size)}</span>
                <button
                  type="button"
                  aria-label="Choose a different file"
                  disabled={isUploading}
                  onClick={() => setPicked(null)}
                  className="rounded p-1 hover:bg-gray-100 dark:hover:bg-zinc-800"
                >
                  <X className="h-4 w-4 text-gray-500" />
                </button>
              </div>
              <div>
                <div className="mb-1 text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                  Who signed it?
                </div>
                <QuickChips
                  options={IPD_DOCUMENT_SIGNERS.map((signer) => ({
                    label: signer,
                    active: signedBy === signer,
                    onClick: () => setSignedBy(signer),
                  }))}
                />
              </div>
              <div>
                <label htmlFor="consent-signer-name" className="mb-1 block text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
                  Signer&apos;s name
                </label>
                <Input
                  id="consent-signer-name"
                  maxLength={160}
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="Name written on the form"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={isUploading} onClick={() => setPicked(null)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isUploading}
                  onClick={() => void upload()}
                  className="text-white"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {isUploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                  Upload
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
