import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("pending payment route is isolated from the tenant dashboard layout", () => {
  const dashboardRoutePath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(dashboard)",
    "billing",
    "pending-payment",
    "page.tsx",
  );
  const paymentGateRoutePath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(payment-gate)",
    "billing",
    "pending-payment",
    "page.tsx",
  );
  const paymentGateLayoutPath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "app",
    "(tenant)",
    "tenant",
    "(payment-gate)",
    "layout.tsx",
  );

  assert.equal(fs.existsSync(dashboardRoutePath), false);
  assert.equal(fs.existsSync(paymentGateRoutePath), true);

  const layoutSource = fs.readFileSync(paymentGateLayoutPath, "utf8");
  assert.doesNotMatch(layoutSource, /TenantDashboardLayout/);
  assert.match(layoutSource, /<Toaster position="bottom-right" richColors \/>/);
});

test("pending payment page does not depend on dashboard shell context", () => {
  const pagePath = path.join(import.meta.dirname, "PendingPaymentGatePage.tsx");
  const source = fs.readFileSync(pagePath, "utf8");

  assert.doesNotMatch(source, /PageHeader/);
  assert.doesNotMatch(source, /useTenantDashboardContext/);
  assert.match(source, /Payment Gate/);
  assert.match(source, /Pending Payment/);
});

test("pending payment page loads stored tenant status before manual reconciliation", () => {
  const pagePath = path.join(import.meta.dirname, "PendingPaymentGatePage.tsx");
  const source = fs.readFileSync(pagePath, "utf8");

  assert.match(source, /useEffect\(\(\) => \{\s*void refreshStatus\(\);\s*\}, \[refreshStatus\]\);/s);
  assert.match(source, /onClick=\{\(\) => \{\s*setProcessing\(true\);\s*void refreshStatus\(true\);/s);
});
