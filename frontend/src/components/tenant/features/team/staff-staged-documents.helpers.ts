import type { StaffDocumentKind } from "@/services/staff-documents.service";
import {
  MULTIPLE_DOCUMENT_KINDS,
  checkDocumentFile,
} from "./staff-documents.helpers";

/**
 * Documents chosen while registering a new staff member.
 *
 * A new member has no record to attach files to, so the wizard holds the
 * chosen files here and sends them one by one right after the record is
 * created. A file that fails to go up never undoes the member: it is reported
 * by name, to be added again from the member's profile.
 */
export type StagedDocumentStatus = "pending" | "uploading" | "uploaded" | "failed";

export interface StagedStaffDocument<F extends StagedFile = File> {
  id: string;
  kind: StaffDocumentKind;
  /** The row's title, used to name the document in messages. */
  title: string;
  file: F;
  status: StagedDocumentStatus;
  error?: string;
}

/** The parts of a `File` these helpers read, so tests need no real file. */
export interface StagedFile {
  name: string;
  type: string;
  size: number;
}

/**
 * Adds a chosen file to the list, with the same checks the edit form makes.
 * A single-file kind keeps only the newest choice, as the server replaces it.
 */
export function stageDocument<F extends StagedFile>(
  list: StagedStaffDocument<F>[],
  entry: { id: string; kind: StaffDocumentKind; title: string; file: F },
): { list: StagedStaffDocument<F>[]; error: string | null } {
  const error = checkDocumentFile(entry.kind, entry.file);
  if (error) return { list, error };
  const keepOthers = MULTIPLE_DOCUMENT_KINDS.includes(entry.kind);
  return {
    list: [
      ...list.filter((item) => keepOthers || item.kind !== entry.kind),
      { ...entry, status: "pending" },
    ],
    error: null,
  };
}

export function unstageDocument<F extends StagedFile>(
  list: StagedStaffDocument<F>[],
  id: string,
): StagedStaffDocument<F>[] {
  return list.filter((item) => item.id !== id);
}

export function updateStagedDocument<F extends StagedFile>(
  list: StagedStaffDocument<F>[],
  id: string,
  patch: Pick<StagedStaffDocument<F>, "status" | "error">,
): StagedStaffDocument<F>[] {
  return list.map((item) =>
    item.id === id ? { ...item, status: patch.status, error: patch.error } : item,
  );
}

/** What still has to go up: everything not already uploaded. */
export function buildUploadQueue<F extends StagedFile>(
  list: StagedStaffDocument<F>[],
): StagedStaffDocument<F>[] {
  return list.filter((item) => item.status !== "uploaded");
}

export interface StagedUploadResult {
  id: string;
  title: string;
  fileName: string;
  ok: boolean;
  error?: string;
}

/**
 * Sends each queued file in turn, reporting every change of status. Never
 * throws: a failed file is recorded and the rest still go.
 */
export async function uploadStagedDocuments<F extends StagedFile>(
  queue: StagedStaffDocument<F>[],
  upload: (kind: StaffDocumentKind, file: F) => Promise<unknown>,
  onStatus: (
    id: string,
    patch: Pick<StagedStaffDocument<F>, "status" | "error">,
  ) => void,
): Promise<StagedUploadResult[]> {
  const results: StagedUploadResult[] = [];
  for (const item of queue) {
    onStatus(item.id, { status: "uploading", error: undefined });
    try {
      await upload(item.kind, item.file);
      onStatus(item.id, { status: "uploaded", error: undefined });
      results.push({
        id: item.id,
        title: item.title,
        fileName: item.file.name,
        ok: true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed";
      onStatus(item.id, { status: "failed", error: message });
      results.push({
        id: item.id,
        title: item.title,
        fileName: item.file.name,
        ok: false,
        error: message,
      });
    }
  }
  return results;
}

/** The toast to show once the uploads have finished, or null if none ran. */
export function summariseStagedUploads(results: StagedUploadResult[]): {
  tone: "success" | "error";
  message: string;
  description?: string;
} | null {
  if (results.length === 0) return null;
  const failed = results.filter((result) => !result.ok);
  const uploaded = results.length - failed.length;
  if (failed.length === 0) {
    return {
      tone: "success",
      message:
        uploaded === 1 ? "1 document uploaded" : `${uploaded} documents uploaded`,
    };
  }
  const names = failed
    .map((result) => `${result.title} (${result.fileName}): ${result.error}`)
    .join("; ");
  return {
    tone: "error",
    message:
      failed.length === 1
        ? "The staff member was saved, but 1 document did not upload"
        : `The staff member was saved, but ${failed.length} documents did not upload`,
    description: `${names}. Upload ${failed.length === 1 ? "it" : "them"} again from the staff member's profile.`,
  };
}
