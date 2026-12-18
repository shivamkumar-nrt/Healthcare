import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const code = fs
  .readFileSync(path.join(import.meta.dirname, "TenantStaffPage.tsx"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

/*
 * QA A229: "Approve Onboarding" let a doctor's profile through on a single
 * click. It asks first now - from the row menu, the mobile card and the quick
 * view alike, since all three go through the one handler.
 */
test("approving a staff member's onboarding is confirmed first", () => {
  const handler = code.slice(
    code.indexOf("const handleApproveOnboarding"),
    code.indexOf("const columns"),
  );
  const confirmAt = handler.indexOf("await confirmAction(");
  const approveAt = handler.indexOf("usersService.approveOnboarding(");
  assert.ok(confirmAt > -1, "asks for confirmation");
  assert.ok(confirmAt < approveAt, "before approving");
  assert.match(handler, /if \(!confirmed\) return false;/);
  assert.match(handler, /Approve onboarding for \$\{member\.name\}\?/);

  // Every way in goes through that handler.
  assert.equal(
    (code.match(/handleApproveOnboarding\((row\.original|member)\)/g) ?? []).length,
    3,
  );

  // Backing out of the box leaves the quick view open.
  const quickView = code.slice(code.indexOf("onApprove={"));
  assert.match(
    quickView.slice(0, 500),
    /handleApproveOnboarding\(member\)\s*\.then\(\(approved\) => \{\s*if \(approved\) handleQuickViewClose\(\);\s*\}\)/,
  );
});
