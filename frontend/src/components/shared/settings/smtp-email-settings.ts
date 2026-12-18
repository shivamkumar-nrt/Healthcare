import { z } from "zod";
import type {
  NotificationSettings,
  UpdateNotificationSettingsDto,
} from "@/services/settings.service";

/**
 * The Email (SMTP) settings shared by the clinic's Notifications page and the
 * Super Admin's Settings -> Email (SMTP) page. Both read and write the same
 * `/settings/notifications` record: a clinic's request is scoped to its own
 * tenant, a super admin's to the platform tenant, whose SMTP is what mail falls
 * back to for every clinic that has none of its own.
 */

export const SMTP_ENCRYPTION_VALUES = ["none", "ssl", "tls"] as const;
export const EMAIL_DIGEST_FREQUENCY_VALUES = [
  "realtime",
  "hourly",
  "daily",
  "weekly",
] as const;

const PORT_MESSAGE = "Enter a port between 1 and 65535";

export interface SmtpEmailSettingsValues {
  smtpHost: string;
  smtpPort: number;
  username: string;
  /** Write-only: blank on load, and a blank save keeps the stored password. */
  password?: string;
  encryption: (typeof SMTP_ENCRYPTION_VALUES)[number];
  fromName: string;
  fromEmail: string;
  digestFrequency: (typeof EMAIL_DIGEST_FREQUENCY_VALUES)[number];
}

export type SmtpEmailField = Exclude<
  keyof SmtpEmailSettingsValues,
  "digestFrequency"
>;

export const SMTP_EMAIL_FIELD_LABELS: Record<SmtpEmailField, string> = {
  smtpHost: "SMTP Host",
  smtpPort: "SMTP Port",
  username: "Username",
  password: "Password",
  encryption: "Encryption",
  fromName: "From Name",
  fromEmail: "From Email",
};

/**
 * @param requireServer `true` where an SMTP server must be given (the platform
 *   SMTP is the last stop before the env fallback, so a half-filled one is
 *   worse than none). `false` for a clinic, which may leave every server field
 *   blank to send through the platform SMTP - but once it starts filling the
 *   server in, host and username are both needed.
 */
export function buildSmtpEmailSettingsSchema({
  requireServer,
}: {
  requireServer: boolean;
}) {
  return z
    .object({
      smtpHost: z.string().trim().max(255, "Keep the host under 255 characters"),
      smtpPort: z
        .number({ error: PORT_MESSAGE })
        .int(PORT_MESSAGE)
        .min(1, PORT_MESSAGE)
        .max(65535, PORT_MESSAGE),
      username: z
        .string()
        .trim()
        .max(320, "Keep the username under 320 characters"),
      password: z
        .string()
        .max(500, "Keep the password under 500 characters")
        .optional(),
      encryption: z.enum(SMTP_ENCRYPTION_VALUES, {
        error: "Choose None, SSL or TLS",
      }),
      fromName: z.string().trim().max(200, "Keep the name under 200 characters"),
      fromEmail: z.union([
        z.literal(""),
        z.string().trim().email("Enter a valid email address"),
      ]),
      digestFrequency: z.enum(EMAIL_DIGEST_FREQUENCY_VALUES),
    })
    .superRefine((value, ctx) => {
      const serverStarted = Boolean(value.smtpHost || value.username);
      if (!requireServer && !serverStarted) {
        return;
      }
      if (!value.smtpHost) {
        ctx.addIssue({
          code: "custom",
          path: ["smtpHost"],
          message: "SMTP host is required",
        });
      }
      if (!value.username) {
        ctx.addIssue({
          code: "custom",
          path: ["username"],
          message: "Username is required",
        });
      }
    });
}

/** Saved settings -> form values. The password is never sent back. */
export function toSmtpEmailFormValues(
  email: NotificationSettings["email"],
): SmtpEmailSettingsValues {
  return { ...email, password: "" };
}

/** True once the stored record has everything mail needs to send. */
export function isSmtpConfigured(
  settings: Pick<NotificationSettings, "email" | "emailPasswordConfigured">,
): boolean {
  return Boolean(
    settings.email.smtpHost?.trim() &&
      settings.email.smtpPort &&
      settings.email.username?.trim() &&
      settings.emailPasswordConfigured,
  );
}

/**
 * The PATCH body for a page that edits only the email channel. The endpoint
 * takes the whole record, so every other channel is sent back exactly as it
 * was loaded; their secrets are left out, which the server reads as "keep".
 */
export function buildEmailOnlyUpdatePayload(
  saved: NotificationSettings,
  email: SmtpEmailSettingsValues,
): UpdateNotificationSettingsDto {
  return {
    channelEnabled: saved.channelEnabled,
    enforceToAllBranches: saved.enforceToAllBranches,
    eventMatrix: saved.eventMatrix,
    email: {
      smtpHost: email.smtpHost.trim(),
      smtpPort: email.smtpPort,
      username: email.username.trim(),
      password: email.password?.trim() ?? "",
      encryption: email.encryption,
      fromName: email.fromName.trim(),
      fromEmail: email.fromEmail.trim(),
      digestFrequency: email.digestFrequency,
    },
    sms: saved.sms,
    whatsapp: saved.whatsapp,
    inApp: saved.inApp,
    push: saved.push,
    webhook: saved.webhook,
  };
}

export interface SmtpServerFieldError {
  field: SmtpEmailField;
  message: string;
}

const SMTP_FIELDS = new Set<string>(Object.keys(SMTP_EMAIL_FIELD_LABELS));

/** Every `<dto>.<property>` that opens one class-validator message. */
const SERVER_PROPERTY_PATTERN = /(?:^|,\s*)(\w+)\.(\w+)(?=\s)/g;

/**
 * Splits the API's validation message ("email.smtpPort must not be greater
 * than 65535, email.fromEmail must be an email") into per-field errors for
 * `setError`. Messages can themselves contain commas ("one of the following
 * values: none, ssl, tls"), so the split is on the `<dto>.<property>` markers,
 * not on commas. Whatever is not about an email field is returned as `rest`.
 */
export function mapSmtpServerErrors(message: string): {
  fieldErrors: SmtpServerFieldError[];
  rest: string;
} {
  const matches = [...message.matchAll(SERVER_PROPERTY_PATTERN)];
  const fieldErrors: SmtpServerFieldError[] = [];
  const restParts: string[] = [];
  const clean = (text: string) => text.replace(/^,\s*/, "").replace(/,\s*$/, "").trim();

  const before = clean(message.slice(0, matches[0]?.index ?? message.length));
  if (before) {
    restParts.push(before);
  }

  matches.forEach((match, index) => {
    const [, group, property] = match;
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? message.length;
    if (group === "email" && SMTP_FIELDS.has(property)) {
      const field = property as SmtpEmailField;
      const text = clean(message.slice(start + match[0].length, end));
      fieldErrors.push({
        field,
        message: `${SMTP_EMAIL_FIELD_LABELS[field]} ${text}`.trim(),
      });
      return;
    }
    const text = clean(message.slice(start, end));
    if (text) {
      restParts.push(text);
    }
  });

  return { fieldErrors, rest: restParts.join(", ") };
}
