import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(
  path.join(__dirname, "TenantNotificationSettings.tsx"),
  "utf8",
);

test("tenant notification settings uses react hook form and zod", () => {
  assert.match(source, /useForm<NotificationSettingsFormValues>/);
  assert.match(source, /zodResolver\(notificationSettingsSchema\)/);
  assert.match(source, /settingsService\.getNotificationSettings/);
  assert.match(source, /settingsService\.updateNotificationSettings/);
});

test("tenant notification settings maps server errors and test actions", () => {
  assert.match(source, /setError\("root"/);
  assert.match(source, /settingsService\.sendNotificationTest/);
  assert.doesNotMatch(source, /console\.log\("Saving notification settings/);
  assert.doesNotMatch(source, /@ts-nocheck/);
});

test("tenant notification settings exposes webhook channel controls", () => {
  assert.match(source, /\{ id: "webhook", label: "Webhook", icon: Globe \}/);
  assert.match(source, /webhook: z\.object/);
  assert.match(source, /webhook: false/);
  assert.match(source, /webhook: d\.webhook \?\? false/);
  assert.match(source, /register\("webhook\.url"\)/);
  assert.match(source, /register\("webhook\.signingSecret"\)/);
  assert.match(source, /register\("webhook\.timeoutSeconds"/);
  assert.match(source, /Send Test Webhook/);
});

test("tenant notification settings shows and retries webhook deliveries", () => {
  assert.match(source, /settingsService\.getNotificationWebhookDeliveries/);
  assert.match(source, /settingsService\.retryNotificationWebhookDelivery/);
  assert.match(source, /Recent Deliveries/);
  assert.match(source, /handleRetryWebhook/);
});

test("tenant notification settings renders the shared Email (SMTP) section", () => {
  // The Super Admin's Email (SMTP) page renders the same section, so the two
  // cannot drift apart.
  assert.match(source, /<SmtpEmailSettingsSection/);
  assert.match(source, /buildSmtpEmailSettingsSchema\(\{ requireServer: false \}\)/);
  assert.match(source, /mapSmtpServerErrors\(message\)/);
  assert.match(source, /setError\(`email\.\$\{fieldError\.field\}`/);
  assert.doesNotMatch(source, /register\("email\./);
});
