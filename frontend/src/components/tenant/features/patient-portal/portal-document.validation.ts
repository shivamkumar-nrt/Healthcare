import { z } from "zod";

/** The patient's "Add a document" form on their profile. */
export const portalDocumentSchema = z.object({
  tenantId: z.string().min(1, "Choose your clinic"),
  title: z
    .string()
    .trim()
    .max(255, "Keep the title under 255 characters")
    .optional(),
});

export type PortalDocumentFormValues = z.infer<typeof portalDocumentSchema>;

/**
 * Which part of the form a server refusal belongs to, so it shows there
 * rather than only as a toast: the clinic, or the file (which is not a form
 * field). Null when it belongs to neither.
 */
export function portalDocumentErrorField(
  message: string,
): "tenantId" | "file" | null {
  const text = message.toLowerCase();
  if (/clinic/.test(text)) return "tenantId";
  if (/\b(file|document|pdf|upload|attach)\b/.test(text)) return "file";
  return null;
}
