import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("audit log service builds relative list and export params", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "audit-log.service.ts"),
    "utf8",
  );
  assert.match(source, /params\.set\("view", filters\.view\)/);
  assert.match(source, /params\.set\("search", filters\.search\)/);
  assert.match(source, /clientApi<AuditLogResponse>\(`\/audit\/logs/);
  assert.match(source, /`\/api\/v1\/audit\/logs\/export\$\{buildAuditLogQuery\(filters\)\}`/);
  assert.doesNotMatch(source, /https?:\/\/|auth_token|document\.cookie/);
});
