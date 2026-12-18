import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(__dirname, "settings.service.ts"), "utf8");

test("settings service targets notification settings endpoints", () => {
  assert.match(source, /getNotificationSettings/);
  assert.match(source, /"\/settings\/notifications"/);
  assert.match(source, /updateNotificationSettings/);
  assert.match(source, /sendNotificationTest/);
  assert.match(source, /"\/settings\/notifications\/test"/);
  assert.match(source, /getNotificationWebhookDeliveries/);
  assert.match(source, /"\/settings\/notifications\/webhook-deliveries"/);
  assert.match(source, /retryNotificationWebhookDelivery/);
  assert.match(
    source,
    /`\/settings\/notifications\/webhook-deliveries\/\$\{id\}\/retry`/,
  );
});

test("notification settings service preserves secret-only request fields", () => {
  assert.match(source, /password\?: string/);
  assert.match(source, /authToken\?: string/);
  assert.match(source, /accessToken\?: string/);
  assert.match(source, /serverKey\?: string/);
  assert.match(source, /serviceAccountJson\?: string/);
  assert.match(source, /signingSecret\?: string/);
  assert.match(source, /webhookSigningSecretConfigured/);
});
