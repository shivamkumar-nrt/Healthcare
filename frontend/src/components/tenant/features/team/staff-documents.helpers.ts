import type { StaffDocumentKind } from "@/services/staff-documents.service";

const MB = 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_ONLY: StaffDocumentKind[] = [
  "profile_photograph",
  "digital_signature",
];

/** Kinds a member keeps several of; each other kind is replaced on upload. */
export const MULTIPLE_DOCUMENT_KINDS: StaffDocumentKind[] = [
  "degree_certificate",
  "training_certificate",
];

/** What the file picker offers for a kind. */
export function acceptForKind(kind: StaffDocumentKind): string {
  return IMAGE_ONLY.includes(kind)
    ? IMAGE_TYPES.join(",")
    : [...IMAGE_TYPES, "application/pdf"].join(",");
}

/**
 * The same checks the server makes, so a wrong file is refused before it is
 * sent. Returns the message to show, or null when the file may go.
 */
export function checkDocumentFile(
  kind: StaffDocumentKind,
  file: { type: string; size: number },
): string | null {
  const limit = IMAGE_ONLY.includes(kind) ? 5 * MB : 10 * MB;
  const allowed = acceptForKind(kind).split(",");
  if (!allowed.includes(file.type)) {
    return IMAGE_ONLY.includes(kind)
      ? "Upload a JPG, PNG or WebP image."
      : "Upload a PDF, JPG, PNG or WebP file.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > limit) {
    return `The file is too large. The limit is ${limit / MB} MB.`;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}
