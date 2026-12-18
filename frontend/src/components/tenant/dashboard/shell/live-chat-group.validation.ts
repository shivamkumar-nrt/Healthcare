import { z } from "zod";

/** The "New group" / "Edit group" form in Live Chat. */
export const liveChatGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Group name is required")
    .max(80, "Group name must be 80 characters or fewer"),
  memberUserIds: z
    .array(z.string())
    .min(1, "Pick at least one staff member"),
});

export type LiveChatGroupFormValues = z.infer<typeof liveChatGroupSchema>;

/**
 * Which form field a server refusal belongs to, so it shows under that field
 * rather than only as a toast. Null when it belongs to neither.
 */
export function liveChatGroupErrorField(
  message: string,
): keyof LiveChatGroupFormValues | null {
  const text = message.toLowerCase();
  if (/\bname\b/.test(text)) return "name";
  if (/member|staff/.test(text)) return "memberUserIds";
  return null;
}
