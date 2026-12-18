import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const filePath = path.join(
  import.meta.dirname,
  "patient-notifications.service.ts",
);
const source = fs.readFileSync(filePath, "utf8");

test("patient notifications service targets the patient portal notification endpoints", () => {
  assert.match(source, /ApiEndpoints\.PatientNotifications\.List/);
  assert.match(source, /ApiEndpoints\.PatientNotifications\.MarkRead/);
  assert.match(source, /ApiEndpoints\.PatientNotifications\.MarkAllRead/);
  assert.match(source, /ApiEndpoints\.PatientNotifications\.ById/);
});

test("patient notifications service subscribes to the patient SSE stream", () => {
  assert.match(
    source,
    /new EventSource\(\s*`\/api\/v1\$\{ApiEndpoints\.PatientNotifications\.Stream\}`/s,
  );
  assert.match(
    source,
    /eventSource\.addEventListener\("patient-notification\.changed", handleChange\)/,
  );
});
