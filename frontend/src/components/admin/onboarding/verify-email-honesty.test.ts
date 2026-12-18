import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const source = fs.readFileSync(path.join(import.meta.dirname, "VerifyEmail.tsx"), "utf8");

test("Resend Code asks the server for a new code instead of only restarting a timer", () => {
  assert.match(source, /onboardingService\.resendVerificationCode\(\{ verificationToken \}\)/);
  assert.match(source, /setResendTimer\(secondsUntil\(response\.resendAvailableAt\)\)/);
  // The countdown starts from the server's cooldown, not a fixed 30.
  assert.doesNotMatch(source, /setResendTimer\(30\)/);
  assert.match(source, /setResendTimer\(secondsUntil\(response\.resendAvailableAt\)\);\s*\}\)/);
});

test("the page only claims what the signup actually does", () => {
  // The code goes to the email only; there is no SMS, 2FA or certification.
  assert.doesNotMatch(source, /maskedPhone|registered email and phone/);
  assert.doesNotMatch(source, /HIPAA|Two-factor|End-to-end encrypted/);
});
