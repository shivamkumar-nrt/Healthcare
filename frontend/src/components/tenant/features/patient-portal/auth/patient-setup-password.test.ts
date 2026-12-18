import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient setup password uses boxed OTP input and resend action", () => {
  const filePath = path.join(
    import.meta.dirname,
    "PatientSetupPasswordPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /<InputOTP/);
  assert.match(source, /<InputOTPGroup/);
  assert.match(source, /<InputOTPSlot/);
  assert.match(source, /handleResendCode/);
  // A resend asks again with whatever the patient typed, email or mobile:
  // the server no longer returns a patient id to resend by.
  assert.doesNotMatch(source, /resendPatientPasswordSetupCode/);
  assert.match(
    source,
    /requestPatientPasswordSetup\(\{\s*identifier: requested\.value,?\s*\}\)/,
  );
  assert.match(source, /Resend Code/);
});

test("patient reset password can resend the code through the API", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "PatientResetPasswordPage.tsx"),
    "utf8",
  );

  assert.match(source, /handleResendCode/);
  assert.match(
    source,
    /requestPatientPasswordReset\(\{\s*identifier: identifier\.value,?\s*\}\)/,
  );
  assert.match(source, /Resend Code/);
  // No sample code in the box: 123456 is the real interim fallback code.
  assert.doesNotMatch(source, /placeholder="123456"/);
});

test("patient auth screens carry no sample addresses", () => {
  for (const file of [
    "PatientLoginPage.tsx",
    "PatientForgotPasswordPage.tsx",
    "PatientSetupPasswordPage.tsx",
    "PatientResetPasswordPage.tsx",
    "PatientAuthShell.tsx",
  ]) {
    const source = fs.readFileSync(
      path.join(import.meta.dirname, file),
      "utf8",
    );
    assert.doesNotMatch(source, /example\.com/, file);
    assert.doesNotMatch(source, /&copy; 20\d\d/, file);
  }
});
