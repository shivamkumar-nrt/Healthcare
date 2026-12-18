import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("settings service exposes AI reporting through relative clientApi calls", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "settings.service.ts"),
    "utf8",
  );

  assert.match(source, /AI_REPORTING_DATA_SCOPES/);
  assert.match(
    source,
    /clientApi<AiReportingSettings>\("\/settings\/ai-reporting"/,
  );
  assert.match(source, /method: "PATCH"/);
  assert.doesNotMatch(source, /https?:\/\/|auth_token|document\.cookie/);
});
