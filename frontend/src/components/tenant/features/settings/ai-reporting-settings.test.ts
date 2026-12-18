import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("AI reporting settings use RHF, Zod, and settings service", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "TenantAiReportingSettings.tsx"),
    "utf8",
  );

  assert.match(source, /useForm<AiReportingSettingsFormValues>/);
  assert.match(source, /zodResolver\(aiReportingSettingsSchema\)/);
  assert.match(source, /settingsService\s*\.\s*getAiReportingSettings/);
  assert.match(source, /settingsService\.updateAiReportingSettings/);
  assert.doesNotMatch(source, /fetch\(|auth_token|document\.cookie/);
});
