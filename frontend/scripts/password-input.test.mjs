import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const passwordInputSource = readFileSync("src/components/ui/password-input.tsx", "utf8");

test("PasswordInput exposes an eye toggle and switches between hidden and visible values", () => {
  assert.match(passwordInputSource, /EyeOff/);
  assert.match(passwordInputSource, /Eye/);
  assert.match(passwordInputSource, /type=\{isVisible \? "text" : "password"\}/);
  assert.match(passwordInputSource, /aria-label=\{toggleLabel\}/);
});

test("plain password forms use PasswordInput instead of raw password fields", () => {
  const files = [
    "src/components/admin/onboarding/Register.tsx",
    "src/components/admin/pages/users/CreateUserPage.tsx",
    "src/components/admin/pages/auth/ForcePasswordChange.tsx",
    "src/components/admin/pages/auth/ResetPassword.tsx",
    "src/components/tenant/features/patient-portal/auth/PatientLoginPage.tsx",
    "src/components/tenant/features/patient-portal/auth/PatientResetPasswordPage.tsx",
  ];

  // The subscription page was listed for its CVV field. Cards are now entered
  // only in Razorpay's checkout (QA A188), so the page holds no secret field
  // at all - and it must not grow a raw one back.
  assert.doesNotMatch(
    readFileSync(
      "src/components/tenant/features/subscription/SubscriptionManagementPage.tsx",
      "utf8",
    ),
    /type="password"/,
  );

  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.match(source, /PasswordInput/, `${file} should use PasswordInput`);
    assert.doesNotMatch(source, /type="password"/, `${file} should not use raw password fields`);
  }
});
