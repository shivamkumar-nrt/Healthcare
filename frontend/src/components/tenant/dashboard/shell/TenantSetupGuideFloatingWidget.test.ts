import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("TenantSetupGuideFloatingWidget uses the setup guide SSE stream instead of polling", () => {
  const widgetPath = path.join(
    import.meta.dirname,
    "TenantSetupGuideFloatingWidget.tsx",
  );
  const source = fs.readFileSync(widgetPath, "utf8");

  assert.match(source, /subscribeToSetupGuideStream/);
  assert.doesNotMatch(source, /setInterval/);
  assert.doesNotMatch(source, /visibilitychange/);
  assert.doesNotMatch(source, /createSetupGuideRequestCoordinator/);
});
