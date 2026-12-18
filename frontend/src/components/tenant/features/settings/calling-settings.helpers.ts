import { z } from "zod";

export const MASKED_SECRET = "********";

export const callingSettingsSchema = z
  .object({
    callingEnabled: z.boolean(),
    defaultProvider: z.enum(["zoom", "google_meet"]),
    zoomEnabled: z.boolean(),
    zoomAccountId: z.string().max(255).optional(),
    zoomClientId: z.string().max(255).optional(),
    zoomClientSecret: z.string().max(500).optional(),
    googleMeetEnabled: z.boolean(),
    googleClientId: z.string().max(255).optional(),
    googleClientSecret: z.string().max(500).optional(),
    googleRefreshToken: z.string().max(1000).optional(),
    googleCalendarId: z.string().max(255).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.callingEnabled) {
      return;
    }

    if (value.defaultProvider === "zoom") {
      if (!value.zoomEnabled) {
        ctx.addIssue({
          code: "custom",
          path: ["zoomEnabled"],
          message: "Enable Zoom or choose Google Meet as default.",
        });
      }
      for (const key of ["zoomAccountId", "zoomClientId"] as const) {
        if (!value[key]?.trim()) {
          ctx.addIssue({
            code: "custom",
            path: [key],
            message: "This field is required for Zoom.",
          });
        }
      }
      return;
    }

    if (!value.googleMeetEnabled) {
      ctx.addIssue({
        code: "custom",
        path: ["googleMeetEnabled"],
        message: "Enable Google Meet or choose Zoom as default.",
      });
    }
    if (!value.googleClientId?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["googleClientId"],
        message: "This field is required for Google Meet.",
      });
    }
    if (!value.googleCalendarId?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["googleCalendarId"],
        message: "Calendar ID is required.",
      });
    }
  });

export type CallingSettingsFormValues = z.infer<typeof callingSettingsSchema>;

export function normalizeSecretForApi(value?: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === MASKED_SECRET) {
    return undefined;
  }
  return trimmed;
}

export function mapCallingSettingsServerError(message: string): {
  field: keyof CallingSettingsFormValues | "root";
  message: string;
} {
  const normalized = message.toLowerCase();
  if (normalized.includes("zoom")) {
    return { field: "zoomClientSecret", message };
  }
  if (normalized.includes("google")) {
    return { field: "googleRefreshToken", message };
  }
  return { field: "root", message };
}
