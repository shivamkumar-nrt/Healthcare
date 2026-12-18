import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { NotificationSettings } from "@/services/settings.service";
import {
  buildEmailOnlyUpdatePayload,
  buildSmtpEmailSettingsSchema,
  isSmtpConfigured,
  mapSmtpServerErrors,
  toSmtpEmailFormValues,
  type SmtpEmailSettingsValues,
} from "./smtp-email-settings";

const validEmail: SmtpEmailSettingsValues = {
  smtpHost: "smtp.example.com",
  smtpPort: 587,
  username: "mailer@example.com",
  password: "",
  encryption: "tls",
  fromName: "Klinivate",
  fromEmail: "noreply@example.com",
  digestFrequency: "realtime",
};

const blankEmail: SmtpEmailSettingsValues = {
  ...validEmail,
  smtpHost: "",
  username: "",
  fromName: "",
  fromEmail: "",
};

function fieldErrors(result: { success: boolean; error?: unknown }) {
  assert.equal(result.success, false);
  const issues = (result.error as { issues: { path: PropertyKey[]; message: string }[] })
    .issues;
  return Object.fromEntries(issues.map((issue) => [String(issue.path[0]), issue.message]));
}

describe("platform SMTP schema (requireServer)", () => {
  const schema = buildSmtpEmailSettingsSchema({ requireServer: true });

  test("accepts a complete server and trims what it keeps", () => {
    const result = schema.safeParse({ ...validEmail, smtpHost: "  smtp.example.com " });
    assert.equal(result.success, true);
    assert.equal(result.data?.smtpHost, "smtp.example.com");
  });

  test("requires host and username", () => {
    const errors = fieldErrors(schema.safeParse(blankEmail));
    assert.equal(errors.smtpHost, "SMTP host is required");
    assert.equal(errors.username, "Username is required");
  });

  test("keeps the port within 1-65535 and whole", () => {
    for (const smtpPort of [0, 65536, 25.5, Number.NaN]) {
      const errors = fieldErrors(schema.safeParse({ ...validEmail, smtpPort }));
      assert.equal(errors.smtpPort, "Enter a port between 1 and 65535", String(smtpPort));
    }
    assert.equal(schema.safeParse({ ...validEmail, smtpPort: 1 }).success, true);
    assert.equal(schema.safeParse({ ...validEmail, smtpPort: 65535 }).success, true);
  });

  test("checks the from email and allows it blank", () => {
    const errors = fieldErrors(schema.safeParse({ ...validEmail, fromEmail: "not-an-email" }));
    assert.equal(errors.fromEmail, "Enter a valid email address");
    assert.equal(schema.safeParse({ ...validEmail, fromEmail: "" }).success, true);
  });

  test("only allows none, ssl or tls", () => {
    const errors = fieldErrors(
      schema.safeParse({ ...validEmail, encryption: "starttls" as never }),
    );
    assert.equal(errors.encryption, "Choose None, SSL or TLS");
    for (const encryption of ["none", "ssl", "tls"] as const) {
      assert.equal(schema.safeParse({ ...validEmail, encryption }).success, true);
    }
  });

  test("a blank password is valid - it keeps the stored one", () => {
    assert.equal(schema.safeParse({ ...validEmail, password: "" }).success, true);
  });
});

describe("clinic SMTP schema (server optional)", () => {
  const schema = buildSmtpEmailSettingsSchema({ requireServer: false });

  test("an all-blank server is valid: the clinic sends through the platform SMTP", () => {
    assert.equal(schema.safeParse(blankEmail).success, true);
  });

  test("once the server is started, host and username are both needed", () => {
    const errors = fieldErrors(schema.safeParse({ ...blankEmail, smtpHost: "smtp.clinic.in" }));
    assert.equal(errors.username, "Username is required");
    assert.equal(errors.smtpHost, undefined);
  });
});

const savedSettings = {
  id: "settings-1",
  tenantId: "platform",
  channelEnabled: { email: true, sms: false, whatsapp: false, in_app: true, push: false, webhook: false },
  enforceToAllBranches: false,
  eventMatrix: { booking_confirmation: { email: true } },
  email: { ...validEmail, password: undefined },
  emailPasswordConfigured: true,
  sms: { provider: "twilio", accountSid: "AC1", senderNumber: "", senderId: "", dltTemplatePrefix: "" },
  smsAuthTokenConfigured: true,
  whatsapp: { provider: "meta", businessPhoneNumber: "", phoneNumberId: "", businessAccountId: "", webhookUrl: "" },
  whatsappAccessTokenConfigured: false,
  whatsappWebhookVerifyTokenConfigured: false,
  inApp: { autoDismissAfter: "5", sound: "default", maxVisibleNotifications: "5", notificationRetention: "30" },
  push: { fcmProjectId: "" },
  pushServerKeyConfigured: false,
  pushServiceAccountJsonConfigured: false,
  webhook: { url: "", description: "", timeoutSeconds: 5 },
  webhookSigningSecretConfigured: false,
  createdAt: "2026-10-15T00:00:00.000Z",
  updatedAt: "2026-10-15T00:00:00.000Z",
} as unknown as NotificationSettings;

describe("email-only update payload", () => {
  test("sends the edited email and every other channel back unchanged, without response-only fields", () => {
    const payload = buildEmailOnlyUpdatePayload(savedSettings, {
      ...validEmail,
      smtpHost: " smtp.new.com ",
      password: "  new-pass ",
    });

    assert.equal(payload.email.smtpHost, "smtp.new.com");
    assert.equal(payload.email.password, "new-pass");
    assert.deepEqual(payload.sms, savedSettings.sms);
    assert.deepEqual(payload.channelEnabled, savedSettings.channelEnabled);
    assert.deepEqual(payload.eventMatrix, savedSettings.eventMatrix);
    assert.deepEqual(Object.keys(payload).sort(), [
      "channelEnabled",
      "email",
      "enforceToAllBranches",
      "eventMatrix",
      "inApp",
      "push",
      "sms",
      "webhook",
      "whatsapp",
    ]);
    // Other channels' secrets are left out so the server keeps them.
    assert.equal("authToken" in payload.sms, false);
  });

  test("a blank password goes out blank, which the server reads as keep", () => {
    const payload = buildEmailOnlyUpdatePayload(savedSettings, { ...validEmail, password: "" });
    assert.equal(payload.email.password, "");
  });

  test("the form never starts with a password in it", () => {
    assert.equal(toSmtpEmailFormValues(savedSettings.email).password, "");
  });
});

describe("isSmtpConfigured", () => {
  test("needs host, port, username and a stored password", () => {
    assert.equal(isSmtpConfigured(savedSettings), true);
    assert.equal(isSmtpConfigured({ ...savedSettings, emailPasswordConfigured: false }), false);
    assert.equal(
      isSmtpConfigured({ ...savedSettings, email: { ...savedSettings.email, smtpHost: " " } }),
      false,
    );
  });
});

describe("mapSmtpServerErrors", () => {
  test("splits the API message per email field, keeping commas inside a message", () => {
    const { fieldErrors, rest } = mapSmtpServerErrors(
      "email.smtpPort must not be greater than 65535, email.encryption must be one of the following values: none, ssl, tls, email.fromEmail must be an email",
    );
    assert.deepEqual(fieldErrors, [
      { field: "smtpPort", message: "SMTP Port must not be greater than 65535" },
      {
        field: "encryption",
        message: "Encryption must be one of the following values: none, ssl, tls",
      },
      { field: "fromEmail", message: "From Email must be an email" },
    ]);
    assert.equal(rest, "");
  });

  test("leaves messages about other channels for the page-level error", () => {
    const { fieldErrors, rest } = mapSmtpServerErrors(
      "webhook.url must be a URL address, email.smtpHost must be a string",
    );
    assert.deepEqual(fieldErrors, [
      { field: "smtpHost", message: "SMTP Host must be a string" },
    ]);
    assert.equal(rest, "webhook.url must be a URL address");
  });

  test("a plain message (e.g. an SMTP refusal) maps to no field", () => {
    const { fieldErrors, rest } = mapSmtpServerErrors(
      "Test email failed: Invalid login: 535 5.7.8 Authentication failed",
    );
    assert.deepEqual(fieldErrors, []);
    assert.equal(rest, "Test email failed: Invalid login: 535 5.7.8 Authentication failed");
  });
});
