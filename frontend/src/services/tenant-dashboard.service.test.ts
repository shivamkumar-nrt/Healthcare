import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("subscribeToSetupGuideStream uses the SSE endpoint and snapshot event", () => {
  const servicePath = path.join(import.meta.dirname, "tenant-dashboard.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");
  const apiConfigPath = path.join(import.meta.dirname, "..", "config", "api.ts");
  const apiSource = fs.readFileSync(apiConfigPath, "utf8");

  assert.match(apiSource, /SetupGuideStream:\s*\"\/dashboard\/setup-guide\/stream\"/);
  assert.match(source, /new EventSource\(\s*buildClientApiUrl\(ApiEndpoints\.Dashboard\.SetupGuideStream\)/);
  assert.match(source, /addEventListener\(\"setup-guide\.snapshot\", handleSnapshot\)/);
  assert.match(source, /onSnapshot\(payload\.data\)/);
});

test("tenant overview service builds relative filtered requests", () => {
  const servicePath = path.join(import.meta.dirname, "tenant-dashboard.service.ts");
  const source = fs.readFileSync(servicePath, "utf8");
  const apiConfigPath = path.join(import.meta.dirname, "..", "config", "api.ts");
  const apiSource = fs.readFileSync(apiConfigPath, "utf8");

  assert.match(apiSource, /TenantOverview:\s*"\/dashboard\/tenant-overview"/);
  assert.match(source, /params\.set\("appointmentDate", filters\.appointmentDate\)/);
  assert.match(source, /params\.set\("branchId", filters\.branchId\)/);
  assert.match(source, /ApiEndpoints\.Dashboard\.TenantOverview/);
  assert.doesNotMatch(source, /https?:\/\//);
});
