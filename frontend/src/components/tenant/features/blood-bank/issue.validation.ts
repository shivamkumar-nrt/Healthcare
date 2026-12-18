import { z } from "zod";

export type AuthoriserMode = "self" | "pick";

export interface IssueFormValues {
  reservationId: string;
  receivingDepartmentId: string;
  receivedByName: string;
  remarks: string;
  authorizedByUserId: string;
}

/**
 * The authoriser rule mirrors the server: a caller holding `issue:approve`
 * authorises their own issue; anyone else must name another staff member.
 */
export function buildIssueSchema(mode: AuthoriserMode) {
  return z
    .object({
      reservationId: z.string().min(1, "Select an active reservation"),
      receivingDepartmentId: z.string(),
      receivedByName: z
        .string()
        .trim()
        .max(160, "Receiver name must be 160 characters or fewer"),
      remarks: z
        .string()
        .trim()
        .max(2000, "Remarks must be 2000 characters or fewer"),
      authorizedByUserId: z.string(),
    })
    .superRefine((values, ctx) => {
      if (mode === "pick" && !values.authorizedByUserId) {
        ctx.addIssue({
          code: "custom",
          path: ["authorizedByUserId"],
          message: "Select the staff member who authorises this issue",
        });
      }
    });
}
