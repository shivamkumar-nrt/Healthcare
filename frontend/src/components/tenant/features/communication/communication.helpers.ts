import { z } from "zod";

/*
 * TODO: regenerate api types — backend was unavailable.
 * These mirror the backend's Communication*Dto (modules-tenant/communication/
 * dto/communication.dto.ts). A full `npm run generate:api-types` rewrites the
 * whole shared file against the current backend (and breaks unrelated
 * screens), so the communication shapes are declared here, as the insurance
 * module does, until the shared file is regenerated.
 */

export const TEMPLATE_CHANNELS = ["whatsapp", "sms", "email"] as const;
export type TemplateChannel = (typeof TEMPLATE_CHANNELS)[number];

export const TEMPLATE_LANGUAGES = ["en", "hi"] as const;
export type TemplateLanguage = (typeof TEMPLATE_LANGUAGES)[number];

export const TEMPLATE_CATEGORIES = [
  "appointments",
  "clinical",
  "billing",
  "pharmacy",
] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export interface TemplateVariable {
  name: string;
  label: string;
  sample: string;
}

export interface EventChannelState {
  channel: TemplateChannel;
  enabled: boolean;
  channelActive: boolean;
  customized: boolean;
}

export interface CommunicationEventSummary {
  eventId: string;
  label: string;
  description: string;
  category: TemplateCategory;
  scheduled: boolean;
  singleMessage: boolean;
  languages: TemplateLanguage[];
  channels: EventChannelState[];
  updatedAt: string | null;
}

export interface TemplateContent {
  channel: TemplateChannel;
  language: TemplateLanguage;
  subject: string;
  body: string;
  defaultSubject: string;
  defaultBody: string;
  hasCustom: boolean;
  isActive: boolean;
  whatsappTemplateName: string | null;
  whatsappTemplateLanguage: string | null;
  whatsappTemplateParams: string[];
  smsDltTemplateId: string | null;
  updatedAt: string | null;
}

export interface CommunicationEventDetail extends CommunicationEventSummary {
  variables: TemplateVariable[];
  templates: TemplateContent[];
}

export interface TemplatePreview {
  subject: string;
  body: string;
  html: string;
  characterCount: number;
  smsSegments: number;
  unknownVariables: string[];
  error: string | null;
}

export interface TemplateTestResult {
  status: "SENT" | "SKIPPED" | "FAILED";
  reason: string | null;
}

export interface CommunicationLogEntry {
  id: string;
  eventId: string;
  eventLabel: string;
  channel: string;
  status: "SENT" | "SKIPPED" | "FAILED";
  reason: string | null;
  recipientMasked: string | null;
  templateSource: "custom" | "default" | "none";
  deliveryMode: string | null;
  entityType: string | null;
  entityId: string | null;
  source: string | null;
  createdAt: string;
}

export interface CommunicationLogSummary {
  sent: number;
  failed: number;
  skipped: number;
}

// ── Labels ─────────────────────────────────────────────────────────────────

export const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  sms: "SMS",
  email: "Email",
  push: "Push",
  webhook: "Webhook",
};

export const CATEGORY_LABELS: Record<TemplateCategory, string> = {
  appointments: "Appointments",
  clinical: "Clinical",
  billing: "Billing & Payments",
  pharmacy: "Pharmacy",
};

export const LANGUAGE_LABELS: Record<TemplateLanguage, string> = {
  en: "English",
  hi: "हिन्दी (Hindi)",
};

export const LOG_STATUSES = ["SENT", "FAILED", "SKIPPED"] as const;
export const LOG_STATUS_LABELS: Record<string, string> = {
  SENT: "Sent",
  FAILED: "Failed",
  SKIPPED: "Skipped",
};

/** Short failure / skip codes from the API, in words a receptionist reads. */
const REASON_LABELS: Record<string, string> = {
  channel_disabled: "Switched off for this message",
  notification_settings_missing: "Channels not set up",
  missing_phone_recipient: "No mobile number",
  missing_email_recipient: "No email address",
  missing_push_recipient: "No app installed",
  provider_rejected: "Provider rejected it",
  provider_error: "Provider error",
  whatsapp_not_configured: "WhatsApp not configured",
  sms_not_configured: "SMS not configured",
  email_not_configured: "Email not configured",
  channel_not_configured: "Channel not configured",
};

export function describeReason(reason: string | null | undefined): string {
  if (!reason) return "—";
  return REASON_LABELS[reason] ?? reason.replace(/_/g, " ");
}

/** The label the editor shows above the subject line for each channel. */
export function subjectLabel(channel: TemplateChannel): string {
  return channel === "email" ? "Subject" : "Title (app notification)";
}

/** Tab label: a pharmacy message has one wording for WhatsApp and email. */
export function channelTabLabel(
  channel: TemplateChannel,
  singleMessage: boolean,
): string {
  return singleMessage ? "WhatsApp & Email" : CHANNEL_LABELS[channel];
}

export function formatLogTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatUpdatedAt(value: string | null): string {
  if (!value) return "Default wording";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return `Edited ${date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`;
}

/** Every `{{variable}}` a text refers to, conditionals included. */
export function extractVariables(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(
    /\{\{\s*(?:#if\s+)?([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g,
  )) {
    if (match[1] !== "else") found.add(match[1]);
  }
  return [...found];
}

/** Insert `{{name}}` at the cursor (or the end), returning text and new cursor. */
export function insertVariable(
  text: string,
  name: string,
  selectionStart: number | null,
  selectionEnd: number | null,
): { text: string; cursor: number } {
  const token = `{{${name}}}`;
  const start = selectionStart ?? text.length;
  const end = selectionEnd ?? start;
  return {
    text: `${text.slice(0, start)}${token}${text.slice(end)}`,
    cursor: start + token.length,
  };
}

// ── Editor form ────────────────────────────────────────────────────────────

/**
 * The editor's schema, built per event so an unknown `{{variable}}` is caught
 * before the save rather than by the API.
 */
export function buildTemplateFormSchema(
  allowedVariables: string[],
  channel: TemplateChannel,
) {
  const knownOnly = (label: string) => (value: string) => {
    const unknown = extractVariables(value).filter(
      (name) => !allowedVariables.includes(name),
    );
    return unknown.length === 0
      ? true
      : `${unknown.map((name) => `{{${name}}}`).join(", ")} ${unknown.length === 1 ? "is" : "are"} not available in this ${label}.`;
  };
  const balancedIfs = (value: string) =>
    (value.match(/\{\{\s*#if\b/g) ?? []).length ===
    (value.match(/\{\{\s*\/if\s*\}\}/g) ?? []).length;

  return z
    .object({
      subject: z
        .string()
        .trim()
        .min(1, `${subjectLabel(channel)} is required`)
        .max(200, "Keep it under 200 characters"),
      body: z
        .string()
        .trim()
        .min(1, "Message is required")
        .max(4000, "Keep the message under 4000 characters"),
      whatsappTemplateName: z
        .string()
        .trim()
        .max(120)
        .regex(
          /^[a-z0-9_]*$/,
          "Use lowercase letters, numbers and underscores only",
        ),
      whatsappTemplateLanguage: z
        .string()
        .trim()
        .regex(
          /^([a-zA-Z]{2,3}(_[A-Z]{2})?)?$/,
          "Use a code like en, hi or en_US",
        ),
      whatsappTemplateParams: z.string().trim().max(500),
      smsDltTemplateId: z
        .string()
        .trim()
        .max(40)
        .regex(/^[0-9A-Za-z_-]*$/, "Letters and numbers only"),
    })
    .superRefine((values, ctx) => {
      for (const field of ["subject", "body"] as const) {
        const verdict = knownOnly(field === "subject" ? "subject" : "message")(
          values[field],
        );
        if (verdict !== true) {
          ctx.addIssue({ code: "custom", path: [field], message: verdict });
        } else if (!balancedIfs(values[field])) {
          ctx.addIssue({
            code: "custom",
            path: [field],
            message: "Every {{#if …}} needs a matching {{/if}}",
          });
        }
      }
      const params = parseParamList(values.whatsappTemplateParams);
      const unknownParams = params.filter(
        (name) => !allowedVariables.includes(name),
      );
      if (unknownParams.length) {
        ctx.addIssue({
          code: "custom",
          path: ["whatsappTemplateParams"],
          message: `${unknownParams.join(", ")} ${unknownParams.length === 1 ? "is" : "are"} not available in this message`,
        });
      }
      if (params.length && !values.whatsappTemplateName) {
        ctx.addIssue({
          code: "custom",
          path: ["whatsappTemplateName"],
          message: "Enter the approved template name these variables belong to",
        });
      }
    });
}

export type TemplateFormValues = z.infer<
  ReturnType<typeof buildTemplateFormSchema>
>;

/** `patientName, {{appointmentDate}}` → `["patientName", "appointmentDate"]`. */
export function parseParamList(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((item) => item.replace(/[{}]/g, "").trim())
    .filter(Boolean);
}

export function toTemplateFormValues(
  content: TemplateContent,
): TemplateFormValues {
  return {
    subject: content.subject,
    body: content.body,
    whatsappTemplateName: content.whatsappTemplateName ?? "",
    whatsappTemplateLanguage: content.whatsappTemplateLanguage ?? "",
    whatsappTemplateParams: content.whatsappTemplateParams.join(", "),
    smsDltTemplateId: content.smsDltTemplateId ?? "",
  };
}

export function toSaveTemplatePayload(
  values: TemplateFormValues,
  channel: TemplateChannel,
) {
  return {
    subject: values.subject.trim(),
    body: values.body.trim(),
    isActive: true,
    ...(channel === "whatsapp"
      ? {
          whatsappTemplateName: values.whatsappTemplateName.trim() || null,
          whatsappTemplateLanguage:
            values.whatsappTemplateLanguage.trim() || null,
          whatsappTemplateParams: parseParamList(values.whatsappTemplateParams),
        }
      : {}),
    ...(channel === "sms"
      ? { smsDltTemplateId: values.smsDltTemplateId.trim() || null }
      : {}),
  };
}

export const testRecipientSchema = (channel: TemplateChannel) =>
  z.object({
    recipient:
      channel === "email"
        ? z.string().trim().email("Enter a valid email address")
        : z
            .string()
            .trim()
            .regex(
              /^\+?[0-9][0-9\s-]{6,18}$/,
              "Enter a mobile number with country code, e.g. +919876543210",
            ),
  });

// ── Message log query ──────────────────────────────────────────────────────

export interface LogListFilters {
  page: number;
  limit: number;
  sortBy?: string;
  search?: string;
  eventId?: string;
  channel?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function buildLogListQuery(filters: LogListFilters): string {
  const query = new URLSearchParams();
  query.set("page", String(filters.page > 0 ? filters.page : 1));
  query.set("limit", String(filters.limit > 0 ? filters.limit : 20));
  query.set("sortBy", filters.sortBy?.trim() || "createdAt:DESC");

  const search = filters.search?.trim();
  if (search) query.set("search", search);
  if (filters.eventId && filters.eventId !== "all") {
    query.set("filter.eventId", `$eq:${filters.eventId}`);
  }
  if (filters.channel && filters.channel !== "all") {
    query.set("filter.channel", `$eq:${filters.channel}`);
  }
  if (
    filters.status &&
    (LOG_STATUSES as readonly string[]).includes(filters.status)
  ) {
    query.set("filter.status", `$eq:${filters.status}`);
  }

  const from =
    filters.fromDate && ISO_DATE.test(filters.fromDate)
      ? `${filters.fromDate}T00:00:00`
      : "";
  const to =
    filters.toDate && ISO_DATE.test(filters.toDate)
      ? `${filters.toDate}T23:59:59.999`
      : "";
  if (from && to) query.set("filter.createdAt", `$btw:${from},${to}`);
  else if (from) query.set("filter.createdAt", `$gte:${from}`);
  else if (to) query.set("filter.createdAt", `$lte:${to}`);

  return `?${query.toString()}`;
}
