import { buildClientApiUrl } from "@/lib/client-api";

export type StaffDocumentKind =
  | "profile_photograph"
  | "government_photo_id"
  | "council_certificate"
  | "degree_certificate"
  | "training_certificate"
  | "pharmacy_registration_certificate"
  | "digital_signature"
  | "indemnity_policy";

export interface StaffDocument {
  id: string;
  kind: StaffDocumentKind;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  isVerified: boolean;
}

/**
 * The same four actions, reached two ways: an administrator by staff id
 * (signed in), the member themselves by their onboarding link's token.
 */
export interface StaffDocumentsApi {
  list(): Promise<StaffDocument[]>;
  upload(kind: StaffDocumentKind, file: File): Promise<StaffDocument>;
  /** The file's contents, to show or download. Never a public URL. */
  open(documentId: string): Promise<Blob>;
  remove(documentId: string): Promise<void>;
}

async function readEnvelope<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => ({}))) as {
    data?: T;
    message?: string;
  };
  if (!response.ok) {
    throw new Error(
      response.status === 413
        ? "The file is too large."
        : json.message || "Request failed",
    );
  }
  return json.data as T;
}

async function readBlob(response: Response): Promise<Blob> {
  if (!response.ok) {
    const json = (await response.json().catch(() => ({}))) as {
      message?: string;
    };
    throw new Error(json.message || "Could not open the document");
  }
  return response.blob();
}

const jsonPost = (path: string, body: unknown) =>
  fetch(buildClientApiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const adminStaffDocumentsApi = (userId: string): StaffDocumentsApi => ({
  list: async () =>
    readEnvelope<StaffDocument[]>(
      await fetch(buildClientApiUrl(`/users/${userId}/documents`), {
        cache: "no-store",
      }),
    ),
  upload: async (kind, file) => {
    const form = new FormData();
    form.append("file", file);
    return readEnvelope<StaffDocument>(
      await fetch(buildClientApiUrl(`/users/${userId}/documents/${kind}`), {
        method: "POST",
        body: form,
      }),
    );
  },
  open: async (documentId) =>
    readBlob(
      await fetch(
        buildClientApiUrl(`/users/${userId}/documents/${documentId}/file`),
        { cache: "no-store" },
      ),
    ),
  remove: async (documentId) => {
    await readEnvelope(
      await fetch(
        buildClientApiUrl(`/users/${userId}/documents/${documentId}`),
        {
          method: "DELETE",
        },
      ),
    );
  },
});

export const selfStaffDocumentsApi = (token: string): StaffDocumentsApi => ({
  list: async () =>
    readEnvelope<StaffDocument[]>(
      await jsonPost("/staff-onboarding/documents/list", { token }),
    ),
  upload: async (kind, file) => {
    // Text fields first: the server reads them before the file streams in.
    const form = new FormData();
    form.append("token", token);
    form.append("kind", kind);
    form.append("file", file);
    return readEnvelope<StaffDocument>(
      await fetch(buildClientApiUrl("/staff-onboarding/documents/upload"), {
        method: "POST",
        body: form,
      }),
    );
  },
  open: async (documentId) =>
    readBlob(
      await jsonPost("/staff-onboarding/documents/file", { token, documentId }),
    ),
  remove: async (documentId) => {
    await readEnvelope(
      await jsonPost("/staff-onboarding/documents/delete", {
        token,
        documentId,
      }),
    );
  },
});
