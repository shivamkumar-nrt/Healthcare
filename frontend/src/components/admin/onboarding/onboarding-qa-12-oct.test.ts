import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const read = (...segments: string[]) =>
  fs.readFileSync(path.join(import.meta.dirname, ...segments), "utf8");

// QA 12-Oct row 31: Back on Choose Plan dropped the user into an empty step 1.
test("choose plan offers Back only when there is a review to return to", () => {
  const source = read("SelectPlan.tsx");

  assert.match(
    source,
    /const canGoBack = resumeData\?\.currentStep === 4 && Boolean\(effectiveToken\)/,
  );
  assert.match(source, /\{canGoBack \? \(\s*<Button variant="outline" onClick=\{handleBack\}/);

  const handleBack = source.slice(
    source.indexOf("const handleBack = () => {"),
    source.indexOf("const handleSelectPlan"),
  );
  assert.doesNotMatch(handleBack, /\/onboarding\/register/);
  assert.match(handleBack, /buildOnboardingPath\("\/onboarding\/overview"/);
});

// QA 12-Oct row 35: printing the receipt printed the page and its buttons.
test("receipt prints in its own window, never the page's action buttons", () => {
  const source = read("Success.tsx");

  // `noopener` makes window.open return null, which fell through to
  // window.print() of the whole success page.
  assert.doesNotMatch(source, /window\.open\([^)]*noopener/);
  assert.match(source, /printWindow\.opener = null;/);
  assert.match(
    source,
    /className="flex flex-col sm:flex-row items-center justify-center gap-4 print:hidden"/,
  );
  // No page margin, so the browser prints no URL/title header or footer.
  assert.match(source, /@page \{[^}]*margin: 0;/);
});

test("receipt shows the amounts and order the server recorded", () => {
  const source = read("Success.tsx");

  assert.match(source, /const serverPlan = resumeData\?\.selectedPlan \?\? null;/);
  assert.match(source, /serverPlan\?\.subtotalAmount \?\?/);
  assert.match(source, /const tax = serverPlan\?\.taxAmount \?\?/);
  assert.match(source, /const total = serverPlan\?\.totalAmount \?\?/);
  assert.match(source, /const displayOrderNumber = resolvedStatus\?\.orderId \?\? orderNumber;/);
  assert.match(source, /Order #\{displayOrderNumber\}/);
  assert.match(source, /escapeHtml\(displayOrderNumber\)/);
});

// QA 12-Oct row 36: Go to Dashboard landed on a blank login page.
test("go to dashboard hands the owner to their own login with email filled in", () => {
  const success = read("Success.tsx");
  assert.match(success, /buildTenantLoginUrl\(slug, userData\?\.email\)/);
  assert.match(success, /\$\{Routes\.Login\}\$\{handoff\}/);

  const login = read("..", "pages", "auth", "Login.tsx");
  assert.match(login, /parseOnboardedLoginHash\(window\.location\.hash\)/);
  assert.match(login, /setValue\("email", handoff\.email/);
  // The fragment is dropped once read, so a reload does not repeat it.
  assert.match(login, /window\.history\.replaceState\(/);
});
