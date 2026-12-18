/** What the backend accepts for a signed consent form. */
export const CONSENT_ACCEPT = "application/pdf,image/jpeg,image/png";
export const CONSENT_MAX_BYTES = 8 * 1024 * 1024;
export const CONSENT_ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

/**
 * A message when the file would be refused, so the desk finds out before the
 * upload starts; null when it looks fine. The server checks again regardless.
 */
export function consentFileProblem(file: { name: string; type: string; size: number }): string | null {
  if (file.size === 0) return "This file is empty.";
  if (file.size > CONSENT_MAX_BYTES) {
    return `This file is ${formatFileSize(file.size)}. The limit is 8 MB. Try scanning at a lower quality.`;
  }
  const type = file.type.toLowerCase();
  if (!(CONSENT_ALLOWED_TYPES as readonly string[]).includes(type)) {
    return "Upload a PDF, JPEG or PNG file.";
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
