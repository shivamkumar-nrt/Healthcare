import { clientApi } from "@/lib/client-api";
import { normalizeAssetUrl } from "@/lib/asset-url";
import type { ConsultationPrintTemplate } from "@/components/tenant/features/consultations/consultation-print-templates";
import type {
  AppearanceCalendarColors,
  AppearanceCardColorSource,
  AppearanceTypography,
} from "@/lib/appearance";
import type {
  ApiOperationData,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

export type BrandingSettings =
  ApiOperationData<"BrandingSettingsController_getSettings">;
/**
 * `secondaryColor` / `accentColor` are declared here rather than read from the
 * generated OpenAPI types because those are regenerated against a running
 * backend; they drop out of this block once `generate:api-types` is next run.
 */
export type BrandingSettingsExtended = BrandingSettings & {
  currencySymbol?: string;
  secondaryColor?: string;
  accentColor?: string;
};
export type SecuritySettings =
  ApiOperationData<"SecuritySettingsController_getSettings">;
export interface GeneralSettings {
  id: string;
  tenantId: string;
  clinicName: string;
  tagline: string;
  description: string | null;
  primaryColor: string;
  secondaryColor?: string;
  accentColor?: string;
  logoUrl: string | null;
  faviconUrl: string | null;
  phoneNumber: string | null;
  emailAddress: string;
  website: string | null;
  timezone: string;
  language: string;
  currency: string;
  dateFormat: string;
  createdAt: string;
  updatedAt: string;
}

export type UpdateBrandingSettingsDto =
  ApiOperationRequest<"BrandingSettingsController_updateSettings"> & {
    currencySymbol?: string;
    secondaryColor?: string;
    accentColor?: string;
  };

export type UpdateSecuritySettingsDto =
  ApiOperationRequest<"SecuritySettingsController_updateSettings">;

export interface UpdateGeneralSettingsDto {
  clinicName?: string;
  tagline?: string;
  description?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  logoUrl?: string;
  faviconUrl?: string;
  phoneNumber?: string;
  emailAddress?: string;
  website?: string;
  timezone?: string;
  language?: string;
  currency?: string;
  dateFormat?: string;
}

export interface PaymentGatewaySettings {
  razorpayEnabled: boolean;
  razorpayTestMode: boolean;
  razorpayPublishableKey: string;
  razorpaySecretConfigured: boolean;
  razorpayWebhookSecretConfigured: boolean;
  stripeEnabled: boolean;
  stripeTestMode: boolean;
  stripePublishableKey: string;
  stripeSecretConfigured: boolean;
  stripeWebhookSecretConfigured: boolean;
  defaultCurrency: string;
  statementDescriptor: string;
  supportPhone: string | null;
}

export interface UpdatePaymentGatewaySettingsDto {
  razorpayEnabled?: boolean;
  razorpayTestMode?: boolean;
  razorpayPublishableKey?: string;
  razorpaySecretKey?: string;
  razorpayWebhookSecret?: string;
  stripeEnabled?: boolean;
  stripeTestMode?: boolean;
  stripePublishableKey?: string;
  stripeSecretKey?: string;
  stripeWebhookSecret?: string;
  defaultCurrency?: string;
  statementDescriptor?: string;
  supportPhone?: string | null;
}

export interface AiProviderSettings {
  id: string;
  anthropicEnabled: boolean;
  /** The key itself is never sent to the browser - only these two hints. */
  anthropicApiKeyConfigured: boolean;
  anthropicApiKeyHint: string | null;
  anthropicModel: string;
  anthropicMaxOutputTokens: number | null;
  geminiEnabled: boolean;
  geminiApiKeyConfigured: boolean;
  geminiApiKeyHint: string | null;
  geminiApiVersion: string;
  geminiTranscribeModel: string;
  geminiReportModel: string;
  geminiStructuredModel: string;
  geminiLabModel: string;
  geminiTranscribeMaxAttempts: number | null;
  geminiTranscribeFallbackModels: string;
}

export interface UpdateAiProviderSettingsDto {
  anthropicEnabled?: boolean;
  /** Send an empty string to leave the stored key untouched. */
  anthropicApiKey?: string;
  anthropicModel?: string;
  anthropicMaxOutputTokens?: number | null;
  geminiEnabled?: boolean;
  geminiApiKey?: string;
  geminiApiVersion?: string;
  geminiTranscribeModel?: string;
  geminiReportModel?: string;
  geminiStructuredModel?: string;
  geminiLabModel?: string;
  geminiTranscribeMaxAttempts?: number | null;
  geminiTranscribeFallbackModels?: string;
}

export type CallingProvider = "zoom" | "google_meet";

export interface CallingSettings {
  id: string;
  callingEnabled: boolean;
  defaultProvider: CallingProvider;
  zoomEnabled: boolean;
  zoomAccountId: string;
  zoomClientId: string;
  zoomClientSecretConfigured: boolean;
  googleMeetEnabled: boolean;
  googleClientId: string;
  googleClientSecretConfigured: boolean;
  googleRefreshTokenConfigured: boolean;
  googleCalendarId: string;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateCallingSettingsDto {
  callingEnabled?: boolean;
  defaultProvider?: CallingProvider;
  zoomEnabled?: boolean;
  zoomAccountId?: string;
  zoomClientId?: string;
  zoomClientSecret?: string;
  googleMeetEnabled?: boolean;
  googleClientId?: string;
  googleClientSecret?: string;
  googleRefreshToken?: string;
  googleCalendarId?: string;
}

export interface CallingConnectionTest {
  ok: boolean;
  provider: CallingProvider;
}

export interface TelecrmSettings {
  id: string;
  enabled: boolean;
  dataScopes: Record<TelecrmDataScope, boolean>;
  enterpriseId: string;
  asyncAccessTokenConfigured: boolean;
  leadIdentifierApiName: string;
  sourceFieldApiName: string | null;
  sourceFieldValue: string;
  lastTestStatus: string | null;
  lastSyncStatus: string | null;
  lastSyncError: string | null;
  lastTestedAt: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const TELECRM_DATA_SCOPES = [
  "appointments",
  "patientBookings",
  "procedureBookings",
  "websiteFormData",
] as const;

export type TelecrmDataScope = (typeof TELECRM_DATA_SCOPES)[number];

export interface UpdateTelecrmSettingsDto {
  enabled?: boolean;
  dataScopes?: Record<TelecrmDataScope, boolean>;
  enterpriseId?: string;
  asyncAccessToken?: string;
  leadIdentifierApiName?: string;
  sourceFieldApiName?: string;
  sourceFieldValue?: string;
}

export interface TelecrmConnectionTest {
  ok: boolean;
  status: string;
}

export type NotificationChannelId =
  | "email"
  | "sms"
  | "whatsapp"
  | "in_app"
  | "push"
  | "webhook";

export type NotificationEventId =
  | "booking_confirmation"
  | "appointment_reminder"
  | "appointment_cancelled"
  | "appointment_rescheduled"
  | "no_show_alert"
  | "waitlist_available"
  | "new_patient_registered"
  | "patient_checkin"
  | "lab_results_ready"
  | "prescription_ready"
  | "document_repository_shared"
  | "follow_up_due"
  | "follow_up_booked"
  | "payment_received"
  | "payment_due_reminder"
  | "invoice_generated"
  | "refund_processed"
  | "payment_failed"
  | "subscription_renewal"
  | "system_maintenance"
  | "security_alert"
  | "staff_schedule_change"
  | "storage_limit_warning"
  | "announcement_created"
  | "announcement_updated"
  | "announcement_deleted"
  | "support_ticket_created"
  | "support_ticket_updated"
  | "support_ticket_message_added"
  | "support_ticket_status_changed"
  | "tenant_registered"
  | "subscription_invoice_paid"
  | "subscription_renewed"
  | "subscription_overdue"
  | "pharmacy_low_stock"
  | "pharmacy_out_of_stock"
  | "pharmacy_near_expiry"
  | "pharmacy_expired"
  | "pharmacy_invoice_sent"
  | "pharmacy_refill_reminder"
  | "pharmacy_owner_digest"
  | "pharmacy_dues_outstanding"
  | "pharmacy_transfer_overdue"
  | "pharmacy_scheduled_report"
  | "pharmacy_order_ready"
  | "pharmacy_batch_recall"
  | "pharmacy_course_review"
  | "pharmacy_shipment_update"
  | "pharmacy_rfq_sent"
  | "ipd_admission_confirmed"
  | "ipd_discharge_completed"
  | "ipd_bill_ready"
  | "staff_appointment_booked"
  | "staff_appointment_changed"
  | "staff_patient_arrived"
  | "staff_consultation_completed"
  | "staff_payment_received"
  | "staff_lab_order_created"
  | "staff_lab_results_to_verify"
  | "staff_lab_report_ready"
  | "staff_lab_report_acknowledged"
  | "staff_prescription_received"
  | "staff_prescription_dispensed"
  | "staff_procedure_assigned"
  | "staff_procedure_signoff"
  | "staff_plan_approval"
  | "staff_plan_decision"
  | "staff_refund_requested"
  | "staff_refund_decision"
  | "staff_quotation_approval"
  | "staff_quotation_decision"
  | "staff_leave_requested"
  | "staff_leave_decision"
  | "staff_referral_received"
  | "staff_referral_updated"
  | "staff_onboarding_submitted"
  | "staff_onboarding_decision"
  | "staff_account_changed"
  | "staff_role_change"
  | "staff_pharmacy_requisition"
  | "staff_stock_transfer"
  | "staff_purchase_order"
  | "staff_chat_message"
  | "staff_ipd_consult_requested"
  | "staff_ipd_consult_answered"
  | "tenant_account_changed";

export interface NotificationSettings {
  id: string;
  tenantId: string;
  channelEnabled: Record<NotificationChannelId, boolean>;
  enforceToAllBranches: boolean;
  eventMatrix: Record<
    NotificationEventId,
    Record<NotificationChannelId, boolean>
  >;
  email: {
    smtpHost: string;
    smtpPort: number;
    username: string;
    encryption: "none" | "ssl" | "tls";
    fromName: string;
    fromEmail: string;
    digestFrequency: "realtime" | "hourly" | "daily" | "weekly";
  };
  emailPasswordConfigured: boolean;
  sms: {
    provider: "twilio" | "msg91" | "textlocal";
    accountSid: string;
    senderNumber: string;
    senderId: string;
    dltTemplatePrefix: string;
  };
  smsAuthTokenConfigured: boolean;
  whatsapp: {
    provider: "meta";
    businessPhoneNumber: string;
    phoneNumberId: string;
    businessAccountId: string;
    webhookUrl: string;
  };
  whatsappAccessTokenConfigured: boolean;
  whatsappWebhookVerifyTokenConfigured: boolean;
  inApp: {
    autoDismissAfter: "3" | "5" | "10" | "never";
    sound: "none" | "default" | "chime" | "bell";
    maxVisibleNotifications: "3" | "5" | "10";
    notificationRetention: "7" | "30" | "90" | "365";
  };
  push: {
    fcmProjectId: string;
  };
  pushServerKeyConfigured: boolean;
  pushServiceAccountJsonConfigured: boolean;
  webhook: {
    url: string;
    description: string;
    timeoutSeconds: number;
  };
  webhookSigningSecretConfigured: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateNotificationSettingsDto {
  channelEnabled: Record<NotificationChannelId, boolean>;
  enforceToAllBranches: boolean;
  eventMatrix: Record<
    NotificationEventId,
    Record<NotificationChannelId, boolean>
  >;
  email: NotificationSettings["email"] & { password?: string };
  sms: NotificationSettings["sms"] & { authToken?: string };
  whatsapp: NotificationSettings["whatsapp"] & {
    accessToken?: string;
    webhookVerifyToken?: string;
  };
  inApp: NotificationSettings["inApp"];
  push: NotificationSettings["push"] & {
    serverKey?: string;
    serviceAccountJson?: string;
  };
  webhook: NotificationSettings["webhook"] & {
    signingSecret?: string;
  };
}

export interface NotificationWebhookDelivery {
  id: string;
  deliveryId: string;
  eventId: string;
  entityType: string | null;
  entityId: string | null;
  status: "pending" | "delivered" | "retrying" | "failed";
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt: string | null;
  lastAttemptAt: string | null;
  responseStatus: number | null;
  responseSnippet: string | null;
  errorSnippet: string | null;
  createdAt: string;
  updatedAt: string;
}

export const AI_REPORTING_DATA_SCOPES = [
  "overview",
  "revenue",
  "patients",
  "appointments",
  "lab",
  "pharmacy",
  "procedures",
  "communications",
  "audit",
] as const;

export type AiReportingDataScope = (typeof AI_REPORTING_DATA_SCOPES)[number];

/**
 * Every place this product calls an AI model. Mirrors the backend catalogue —
 * the keys are the switches, and the `usage` pairs are how each row finds its
 * own token spend in the AI usage summary.
 */
export const AI_FEATURE_KEYS = [
  "ai_prescription",
  "lab_extraction",
  "report_chat",
  "clinical_summary",
  "patient_journey",
  "patient_intake",
  "ipd_scribe",
] as const;

export type AiFeatureKey = (typeof AI_FEATURE_KEYS)[number];

export interface AiFeatureDefinition {
  key: AiFeatureKey;
  label: string;
  description: string;
  surface: string;
  usage: Array<{ feature: string; purposes: string[] }>;
}

export const AI_FEATURE_CATALOGUE: readonly AiFeatureDefinition[] = [
  {
    key: "ai_prescription",
    label: "AI prescription & scribe",
    description:
      "Records the consultation, drafts the prescription and the intake summary, and retrieves the patient context behind them.",
    surface: "OPD → Consultation → AI mode",
    usage: [
      {
        feature: "ai_prescription",
        purposes: [
          "appointment_transcription",
          "appointment_prescription",
          "appointment_intake",
          "structured_fallback",
          "rag_context",
        ],
      },
    ],
  },
  {
    key: "lab_extraction",
    label: "Lab report extraction",
    description:
      "Reads an uploaded lab report and fills the result values from it.",
    surface: "Lab → Orders → Upload report",
    usage: [{ feature: "lab_extraction", purposes: [] }],
  },
  {
    key: "report_chat",
    label: "AI reports & insights",
    description:
      "Answers questions over the report data allowed by the scopes below.",
    surface: "Reports → AI insights",
    usage: [{ feature: "ai_reporting", purposes: ["report_chat"] }],
  },
  {
    key: "clinical_summary",
    label: "Consultation summary",
    description:
      "Writes the clinical summary of a closed consultation for the record.",
    surface: "OPD → Consultation → Summary",
    usage: [{ feature: "ai_reporting", purposes: ["clinical_summary"] }],
  },
  {
    key: "patient_journey",
    label: "Patient journey history",
    description:
      "Writes the point-wise history above the patient's records register.",
    surface: "Patients → Patient journey",
    usage: [{ feature: "ai_reporting", purposes: ["patient_journey_history"] }],
  },
  {
    key: "patient_intake",
    label: "Intake form reading",
    description:
      "Reads a filled paper intake form and pre-fills the Add Patient form for reception to check.",
    surface: "Patients → Add Patient → Via Intake Form",
    usage: [{ feature: "patient_intake", purposes: [] }],
  },
  {
    key: "ipd_scribe",
    label: "IPD AI scribe",
    description:
      "Turns a dictated round note, order or nursing note into a draft for the clinician to review. Nothing is saved until they accept it.",
    surface: "IPD → Admission → Visits & Notes, Orders, Nursing",
    usage: [{ feature: "ipd_scribe", purposes: [] }],
  },
] as const;

export interface AiReportingSettings {
  id: string;
  tenantId: string;
  enabled: boolean;
  dataScopes: Record<AiReportingDataScope, boolean>;
  featureToggles: Record<AiFeatureKey, boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateAiReportingSettingsDto {
  enabled: boolean;
  dataScopes: Record<AiReportingDataScope, boolean>;
  featureToggles: Record<AiFeatureKey, boolean>;
}

export interface ConsultationSectionLayoutState {
  enabled: boolean;
  defaultOpen: boolean;
  /** On the printed consultation summary; true when not stored. */
  showInPrint?: boolean;
  // Clinic-wide display order (0-based). Optional on read for backward compat
  // with records saved before ordering existed.
  order?: number;
}

export interface ConsultationLayoutSettings {
  id: string;
  tenantId: string;
  sections: Record<string, ConsultationSectionLayoutState>;
  /** Default design of the printed consultation summary. */
  printTemplate: ConsultationPrintTemplate;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateConsultationLayoutSettingsDto {
  sections: Record<string, ConsultationSectionLayoutState>;
  printTemplate?: ConsultationPrintTemplate;
}

/**
 * Clinic-wide appearance. The shapes themselves live in `@/lib/appearance`,
 * which the server layout also imports, so the document head and this client
 * cannot disagree about what a setting means.
 */
export interface AppearanceSettingsRecord {
  id: string;
  tenantId: string;
  typography: AppearanceTypography;
  calendarColors: AppearanceCalendarColors;
  createdAt: string;
  updatedAt: string;
}

/**
 * Every field optional and every colour nullable: a save sends what changed,
 * and `null` for a colour means "back to the built-in", which is a different
 * instruction from omitting the key.
 */
export interface UpdateAppearanceSettingsDto {
  typography?: Partial<AppearanceTypography>;
  calendarColors?: {
    cardColorBy?: AppearanceCardColorSource;
    category?: Record<string, string | null>;
    status?: Record<string, string | null>;
    visitNature?: Record<string, string | null>;
    /** Doctor user id to colour; `null` removes that doctor's colour. */
    doctor?: Record<string, string | null>;
    /** Procedure room id to colour; `null` removes that room's colour. */
    room?: Record<string, string | null>;
  };
}

export interface UserAppearancePreference {
  userId: string;
  /** Percentage of the clinic base size. */
  fontScale: number;
  baseFontSize: number;
  /** What this user actually reads at, after the shared clamp. */
  effectiveFontSize: number;
}

export const settingsService = {
  getBrandingSettings: async (): Promise<BrandingSettingsExtended> => {
    const data = await clientApi<BrandingSettingsExtended>(
      "/settings/branding",
      {
        cache: "no-store",
      },
    );
    return {
      ...data,
      logoUrl: normalizeAssetUrl(data.logoUrl),
      faviconUrl: normalizeAssetUrl(data.faviconUrl),
    };
  },

  updateBrandingSettings: async (
    data: UpdateBrandingSettingsDto,
  ): Promise<BrandingSettingsExtended> => {
    const updated = await clientApi<BrandingSettingsExtended>(
      "/settings/branding",
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
    return {
      ...updated,
      logoUrl: normalizeAssetUrl(updated.logoUrl),
      faviconUrl: normalizeAssetUrl(updated.faviconUrl),
    };
  },

  getPublicBrandingSettings: async (): Promise<BrandingSettingsExtended> => {
    const data = await clientApi<BrandingSettingsExtended>(
      "/settings/branding/public",
      {
        cache: "no-store",
      },
    );
    return {
      ...data,
      logoUrl: normalizeAssetUrl(data.logoUrl),
      faviconUrl: normalizeAssetUrl(data.faviconUrl),
    };
  },

  getSecuritySettings: async (): Promise<SecuritySettings> => {
    return clientApi<SecuritySettings>("/settings/security", {
      cache: "no-store",
    });
  },

  getGeneralSettings: async (): Promise<GeneralSettings> => {
    const data = await clientApi<GeneralSettings>("/settings/general", {
      cache: "no-store",
    });
    return {
      ...data,
      logoUrl: normalizeAssetUrl(data.logoUrl),
      faviconUrl: normalizeAssetUrl(data.faviconUrl),
    };
  },

  updateSecuritySettings: async (
    data: UpdateSecuritySettingsDto,
  ): Promise<SecuritySettings> => {
    return clientApi<SecuritySettings>("/settings/security", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  updateGeneralSettings: async (
    data: UpdateGeneralSettingsDto,
  ): Promise<GeneralSettings> => {
    const updated = await clientApi<GeneralSettings>("/settings/general", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
    return {
      ...updated,
      logoUrl: normalizeAssetUrl(updated.logoUrl),
      faviconUrl: normalizeAssetUrl(updated.faviconUrl),
    };
  },

  getPaymentGatewaySettings: async (): Promise<PaymentGatewaySettings> => {
    return clientApi<PaymentGatewaySettings>("/settings/payment-gateway", {
      cache: "no-store",
    });
  },

  updatePaymentGatewaySettings: async (
    data: UpdatePaymentGatewaySettingsDto,
  ): Promise<PaymentGatewaySettings> => {
    return clientApi<PaymentGatewaySettings>("/settings/payment-gateway", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  getAiProviderSettings: async (): Promise<AiProviderSettings> => {
    return clientApi<AiProviderSettings>("/settings/ai-providers", {
      cache: "no-store",
    });
  },

  updateAiProviderSettings: async (
    data: UpdateAiProviderSettingsDto,
  ): Promise<AiProviderSettings> => {
    return clientApi<AiProviderSettings>("/settings/ai-providers", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  getCallingSettings: async (): Promise<CallingSettings> => {
    return clientApi<CallingSettings>("/settings/calling", {
      cache: "no-store",
    });
  },

  updateCallingSettings: async (
    data: UpdateCallingSettingsDto,
  ): Promise<CallingSettings> => {
    return clientApi<CallingSettings>("/settings/calling", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  testCallingConnection: async (): Promise<CallingConnectionTest> => {
    return clientApi<CallingConnectionTest>(
      "/settings/calling/test-connection",
      {
        method: "POST",
      },
    );
  },

  getTelecrmSettings: async (): Promise<TelecrmSettings> => {
    return clientApi<TelecrmSettings>("/settings/telecrm", {
      cache: "no-store",
    });
  },

  updateTelecrmSettings: async (
    data: UpdateTelecrmSettingsDto,
  ): Promise<TelecrmSettings> => {
    return clientApi<TelecrmSettings>("/settings/telecrm", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  testTelecrmConnection: async (): Promise<TelecrmConnectionTest> => {
    return clientApi<TelecrmConnectionTest>(
      "/settings/telecrm/test-connection",
      {
        method: "POST",
      },
    );
  },

  getNotificationSettings: async (): Promise<NotificationSettings> => {
    return clientApi<NotificationSettings>("/settings/notifications", {
      cache: "no-store",
    });
  },

  updateNotificationSettings: async (
    data: UpdateNotificationSettingsDto,
  ): Promise<NotificationSettings> => {
    return clientApi<NotificationSettings>("/settings/notifications", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  sendNotificationTest: async (
    channel: Exclude<NotificationChannelId, "in_app">,
    recipient?: string,
  ): Promise<{ sent: boolean; channel: string }> => {
    return clientApi<{ sent: boolean; channel: string }>(
      "/settings/notifications/test",
      {
        method: "POST",
        body: JSON.stringify({ channel, recipient }),
      },
    );
  },

  getNotificationWebhookDeliveries: async (): Promise<
    NotificationWebhookDelivery[]
  > => {
    return clientApi<NotificationWebhookDelivery[]>(
      "/settings/notifications/webhook-deliveries",
      { cache: "no-store" },
    );
  },

  retryNotificationWebhookDelivery: async (
    id: string,
  ): Promise<NotificationWebhookDelivery> => {
    return clientApi<NotificationWebhookDelivery>(
      `/settings/notifications/webhook-deliveries/${id}/retry`,
      { method: "POST" },
    );
  },

  getAiReportingSettings: async (): Promise<AiReportingSettings> => {
    return clientApi<AiReportingSettings>("/settings/ai-reporting", {
      cache: "no-store",
    });
  },

  updateAiReportingSettings: async (
    data: UpdateAiReportingSettingsDto,
  ): Promise<AiReportingSettings> => {
    return clientApi<AiReportingSettings>("/settings/ai-reporting", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  getConsultationLayoutSettings:
    async (): Promise<ConsultationLayoutSettings> => {
      return clientApi<ConsultationLayoutSettings>(
        "/settings/consultation-layout",
        { cache: "no-store" },
      );
    },

  updateConsultationLayoutSettings: async (
    data: UpdateConsultationLayoutSettingsDto,
  ): Promise<ConsultationLayoutSettings> => {
    return clientApi<ConsultationLayoutSettings>(
      "/settings/consultation-layout",
      {
        method: "PATCH",
        body: JSON.stringify(data),
      },
    );
  },

  getAppearanceSettings: async (): Promise<AppearanceSettingsRecord> => {
    return clientApi<AppearanceSettingsRecord>("/settings/appearance", {
      cache: "no-store",
    });
  },

  updateAppearanceSettings: async (
    data: UpdateAppearanceSettingsDto,
  ): Promise<AppearanceSettingsRecord> => {
    return clientApi<AppearanceSettingsRecord>("/settings/appearance", {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  getUserAppearancePreference: async (): Promise<UserAppearancePreference> => {
    return clientApi<UserAppearancePreference>("/settings/appearance/me", {
      cache: "no-store",
    });
  },

  updateUserAppearancePreference: async (
    fontScale: number,
  ): Promise<UserAppearancePreference> => {
    return clientApi<UserAppearancePreference>("/settings/appearance/me", {
      method: "PATCH",
      body: JSON.stringify({ fontScale }),
    });
  },
};
