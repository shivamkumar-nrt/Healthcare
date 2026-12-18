import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const callCenterDir = import.meta.dirname;
const frontendSrc = path.resolve(callCenterDir, "../../../..");

test("call center active pages call live service methods", () => {
  const dashboardSource = fs.readFileSync(path.join(callCenterDir, "CallCenterDashboardPage.tsx"), "utf8");
  const logsSource = fs.readFileSync(path.join(callCenterDir, "CallLogsPage.tsx"), "utf8");
  const detailSource = fs.readFileSync(path.join(callCenterDir, "CallDetailPage.tsx"), "utf8");

  assert.match(dashboardSource, /callCenterService\s*\.\s*getDashboard\(/);
  assert.match(dashboardSource, /callCenterService\s*\.\s*getCalls\(/);
  assert.match(dashboardSource, /callCenterService\s*\.\s*createCall\(/);
  assert.match(logsSource, /callCenterService\s*\.\s*getCalls\(/);
  assert.match(logsSource, /callCenterService\s*\.\s*exportCalls\(/);
  assert.match(logsSource, /callCenterService\s*\.\s*createCall\(/);
  assert.match(detailSource, /callCenterService\s*\.\s*getCallById\(/);
  assert.match(detailSource, /callCenterService\s*\.\s*updateNotes\(/);
  assert.match(detailSource, /callCenterService\s*\.\s*createCall\(/);

  for (const source of [dashboardSource, logsSource, detailSource]) {
    assert.doesNotMatch(source, /callRecords|callStats|Exporting call logs|via TeleCRM/);
  }
});

test("call center service uses relative proxy endpoints", () => {
  const serviceSource = fs.readFileSync(
    path.join(frontendSrc, "services", "call-center.service.ts"),
    "utf8",
  );

  assert.match(serviceSource, /ApiEndpoints\.CallCenter\.Dashboard/);
  assert.match(serviceSource, /ApiEndpoints\.CallCenter\.Calls/);
  assert.match(serviceSource, /ApiEndpoints\.CallCenter\.CallsExport/);
  assert.doesNotMatch(serviceSource, /https?:\/\//);
});
