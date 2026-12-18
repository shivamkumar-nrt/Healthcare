"use client";

import { createContext, useContext } from "react";
import type { StaffDocumentKind } from "@/services/staff-documents.service";
import type { StagedStaffDocument } from "../staff-staged-documents.helpers";

/**
 * Files chosen on a new member's form, held until the member is created.
 * The form owns the list (it sends the files after the create succeeds);
 * the upload rows read and change it through this context.
 */
export interface StagedStaffDocumentsValue {
  stagedOf: (kind: StaffDocumentKind) => StagedStaffDocument[];
  stage: (kind: StaffDocumentKind, title: string, file: File) => void;
  unstage: (id: string) => void;
  /** True while the files are being sent: choices are frozen. */
  busy: boolean;
}

export const StagedStaffDocumentsContext =
  createContext<StagedStaffDocumentsValue | null>(null);

/** Null when the form edits a saved member (or outside the wizard). */
export const useStagedStaffDocuments = () =>
  useContext(StagedStaffDocumentsContext);
