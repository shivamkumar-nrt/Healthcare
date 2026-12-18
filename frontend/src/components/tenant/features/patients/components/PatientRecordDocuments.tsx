"use client";

import { useEffect, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  listPatientDocuments,
  type PatientDocument,
} from "@/services/patient-documents.service";
import {
  PATIENT_DOCUMENTS_PERMISSION,
  documentKindLabel,
  formatDocumentSize,
  formatRecordDate,
  summariseAiReading,
} from "../patient-record-details.helpers";

/** Whether this user may see the patient's documents at all. */
export function useCanViewPatientDocuments(): boolean {
  const { permissionSlugs } = useAuth();
  return hasPermissionSlug(permissionSlugs, PATIENT_DOCUMENTS_PERMISSION);
}

/**
 * The files on the patient's record — the scanned intake form and the photos
 * and documents attached at registration, consent forms uploaded at the desk,
 * outside prescriptions and education canvases — newest first, from the API.
 *
 * Drawn in the Journey's card language so it sits in both the record's
 * sidebar and the profile. Renders nothing for a user without the documents
 * permission, rather than a list the API would refuse.
 */
export function PatientRecordDocuments({
  patientId,
  limit,
}: {
  patientId: string;
  /** Show only the newest few, with a count of the rest. */
  limit?: number;
}) {
  const canView = useCanViewPatientDocuments();
  // Keyed by patient so another patient's files never show under this one.
  const [loaded, setLoaded] = useState<{
    patientId: string;
    documents: PatientDocument[] | null;
  } | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!canView) return;
    let active = true;
    listPatientDocuments(patientId)
      .then((documents) => {
        if (active) setLoaded({ patientId, documents });
      })
      .catch(() => {
        if (active) setLoaded({ patientId, documents: null });
      });
    return () => {
      active = false;
    };
  }, [canView, patientId]);

  if (!canView) return null;

  const current = loaded?.patientId === patientId ? loaded : null;
  if (!current) {
    return (
      <p className="flex items-center gap-2 text-[0.75rem] text-[var(--journey-ink-soft)]">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        Loading documents…
      </p>
    );
  }
  if (current.documents === null) {
    return (
      <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
        Documents could not be loaded.
      </p>
    );
  }
  if (current.documents.length === 0) {
    return (
      <p className="text-[0.75rem] text-[var(--journey-ink-soft)]">
        No documents on file.
      </p>
    );
  }

  const visible =
    limit && !showAll ? current.documents.slice(0, limit) : current.documents;
  const hidden = current.documents.length - visible.length;

  return (
    <div className="flex flex-col">
      {visible.map((document) => (
        <div
          key={document.id}
          className="flex items-center gap-2.5 border-b border-dashed border-[var(--journey-line)] py-1.5 last:border-none"
        >
          <FileText
            className="h-3.5 w-3.5 shrink-0 text-[var(--journey-plum)]"
            aria-hidden
          />
          <div className="min-w-0 flex-1">
            <a
              href={document.fileUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block truncate text-[0.78125rem] font-semibold text-[var(--journey-ink)] hover:text-[var(--journey-plum)] hover:underline"
              title={document.title}
            >
              {document.title || "Untitled document"}
            </a>
            <span className="block text-[0.6875rem] text-[var(--journey-ink-soft)]">
              {[
                documentKindLabel(document),
                document.externalLabName,
                document.source === "PATIENT_PORTAL" ? "Patient upload" : null,
                formatRecordDate(document.reportDate ?? document.createdAt),
                formatDocumentSize(document.fileSize),
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {/* AI's reading of an outside lab report, until the lab verifies it. */}
            {summariseAiReading(document) ? (
              <span className="mt-0.5 block text-[0.6875rem] text-violet-700 dark:text-violet-300">
                AI read (unverified): {summariseAiReading(document)}
                {document.labOrderId ? ` · linked to ${document.labOrderId}` : ""}
              </span>
            ) : null}
          </div>
          <a
            href={document.fileUrl}
            download
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Download ${document.title}`}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--journey-ink-soft)] hover:bg-[var(--journey-plum-tint)] hover:text-[var(--journey-plum)]"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
          </a>
        </div>
      ))}
      {hidden > 0 ? (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="journey-display mt-1.5 cursor-pointer text-left text-[0.6875rem] font-semibold text-[var(--journey-slate)] hover:underline"
        >
          View all documents ({current.documents.length})
        </button>
      ) : null}
    </div>
  );
}
