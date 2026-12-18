import { z } from "zod";

const FUTURE_TOLERANCE_MS = 5 * 60_000;

export const REACTION_STATUS_ORDER = [
  "REPORTED",
  "UNDER_INVESTIGATION",
  "RESOLVED",
] as const;
export type ReactionInvestigationStatus = (typeof REACTION_STATUS_ORDER)[number];

export const reactionCreateSchema = z.object({
  transfusionId: z.string().min(1, "Select a transfusion"),
  occurredAt: z
    .string()
    .min(1, "Enter when the reaction occurred")
    .refine(
      (value) => {
        const time = new Date(value).getTime();
        return Number.isNaN(time) || time <= Date.now() + FUTURE_TOLERANCE_MS;
      },
      { message: "Occurred at cannot be in the future" },
    )
    .refine((value) => !Number.isNaN(new Date(value).getTime()), {
      message: "Enter a valid date and time",
    }),
  category: z.string(),
  notes: z.string().trim().max(4000, "Notes must be 4000 characters or fewer"),
});
export type ReactionCreateValues = z.infer<typeof reactionCreateSchema>;

/** Statuses a reaction in `current` may be set to: itself or later, never back. */
export function allowedReactionStatuses(
  current: ReactionInvestigationStatus,
): ReactionInvestigationStatus[] {
  const from = REACTION_STATUS_ORDER.indexOf(current);
  return REACTION_STATUS_ORDER.filter((_, index) => index >= from);
}

export const reactionUpdateSchema = z
  .object({
    current: z.enum(REACTION_STATUS_ORDER),
    investigationStatus: z.enum(REACTION_STATUS_ORDER),
    resolution: z
      .string()
      .trim()
      .max(4000, "Resolution must be 4000 characters or fewer"),
  })
  .superRefine((values, ctx) => {
    if (
      REACTION_STATUS_ORDER.indexOf(values.investigationStatus) <
      REACTION_STATUS_ORDER.indexOf(values.current)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["investigationStatus"],
        message: "Investigation can only move forward",
      });
    }
    if (values.investigationStatus === "RESOLVED" && !values.resolution) {
      ctx.addIssue({
        code: "custom",
        path: ["resolution"],
        message: "A resolution is required to resolve a reaction",
      });
    }
  });
export type ReactionUpdateValues = z.infer<typeof reactionUpdateSchema>;
