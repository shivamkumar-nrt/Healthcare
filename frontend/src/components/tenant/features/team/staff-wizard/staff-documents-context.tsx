"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { toast } from "sonner";
import type {
  StaffDocument,
  StaffDocumentKind,
  StaffDocumentsApi,
} from "@/services/staff-documents.service";
import {
  MULTIPLE_DOCUMENT_KINDS,
  checkDocumentFile,
} from "../staff-documents.helpers";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface StaffDocumentsValue {
  documentsOf: (kind: StaffDocumentKind) => StaffDocument[];
  uploadingKind: StaffDocumentKind | null;
  upload: (kind: StaffDocumentKind, file: File) => Promise<void>;
  open: (document: StaffDocument) => Promise<void>;
  remove: (document: StaffDocument) => Promise<void>;
  /** False when the viewer may only look: Upload and Remove are hidden. */
  canChange: boolean;
}

const StaffDocumentsContext = createContext<StaffDocumentsValue | null>(null);

/**
 * Null outside a provider: the wizard is then registering someone who has no
 * record yet, and the upload rows say so instead of offering a dead button.
 */
export const useStaffDocuments = () => useContext(StaffDocumentsContext);

export function StaffDocumentsProvider({
  api,
  readOnly = false,
  children,
}: {
  api: StaffDocumentsApi;
  /** The viewer lacks the permission the server needs to change documents. */
  readOnly?: boolean;
  children: React.ReactNode;
}) {
  const [documents, setDocuments] = useState<StaffDocument[]>([]);
  const [uploadingKind, setUploadingKind] = useState<StaffDocumentKind | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    api
      .list()
      .then((items) => {
        if (!cancelled) setDocuments(items);
      })
      .catch(() => {
        if (!cancelled) setDocuments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const upload = useCallback(
    async (kind: StaffDocumentKind, file: File) => {
      const problem = checkDocumentFile(kind, file);
      if (problem) {
        toast.error(problem);
        return;
      }
      setUploadingKind(kind);
      try {
        const saved = await api.upload(kind, file);
        setDocuments((current) => [
          // A single-file kind is replaced, as the server does.
          ...current.filter(
            (item) =>
              item.kind !== kind || MULTIPLE_DOCUMENT_KINDS.includes(kind),
          ),
          saved,
        ]);
        toast.success(`${file.name} uploaded`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Upload failed");
      } finally {
        setUploadingKind(null);
      }
    },
    [api],
  );

  const open = useCallback(
    async (document: StaffDocument) => {
      // Opened before the request so the browser treats it as the user's own
      // click and does not block the new tab.
      const tab = window.open("", "_blank");
      try {
        const blob = await api.open(document.id);
        const url = URL.createObjectURL(blob);
        if (tab) tab.location.href = url;
        else window.open(url, "_blank");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } catch (error) {
        tab?.close();
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not open the document",
        );
      }
    },
    [api],
  );

  const remove = useCallback(
    async (document: StaffDocument) => {
      const confirmed = await confirmAction({
        title: `Remove ${document.fileName}?`,
        description: "The document is deleted from this staff record. This cannot be undone.",
        confirmLabel: "Remove",
      });
      if (!confirmed) return;
      try {
        await api.remove(document.id);
        setDocuments((current) =>
          current.filter((item) => item.id !== document.id),
        );
        toast.success(`${document.fileName} removed`);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not remove it",
        );
      }
    },
    [api],
  );

  const value = useMemo<StaffDocumentsValue>(
    () => ({
      documentsOf: (kind) => documents.filter((item) => item.kind === kind),
      uploadingKind,
      upload,
      open,
      remove,
      canChange: !readOnly,
    }),
    [documents, open, readOnly, remove, upload, uploadingKind],
  );

  return (
    <StaffDocumentsContext.Provider value={value}>
      {children}
    </StaffDocumentsContext.Provider>
  );
}
