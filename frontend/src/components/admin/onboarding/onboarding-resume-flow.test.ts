import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("onboarding store is in-memory only", () => {
  const filePath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "stores",
    "onboarding.store.ts",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.doesNotMatch(source, /persist\(/);
  assert.doesNotMatch(source, /sessionStorage/);
  assert.doesNotMatch(source, /localStorage/);
});

test("onboarding resume helper reads onboarding token only from the URL", () => {
  const filePath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "lib",
    "onboarding-resume.ts",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(
    source,
    /const queryToken = searchParams\.get\("onboardingToken"\) \?\? searchParams\.get\("challengeToken"\)/,
  );
  assert.doesNotMatch(source, /storedToken/);
  assert.doesNotMatch(source, /useOnboardingStore/);
  assert.match(source, /export function mapResumeRegistration\(/);
  assert.match(source, /export function mapResumeSelectedPlan\(/);
});

test("register page clears stale onboarding state and restores pre-verification sessions from the server", () => {
  const filePath = path.join(import.meta.dirname, "Register.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(
    source,
    /const verificationToken = searchParams\.get\("verificationToken"\) \?\? ""/,
  );
  assert.match(
    source,
    /const onboardingQueryToken =\s*searchParams\.get\("onboardingToken"\) \?\? searchParams\.get\("challengeToken"\)/,
  );
  assert.match(
    source,
    /if \(!verificationToken && !onboardingQueryToken\) \{\s*onboardingStorage\.clear\(\)/s,
  );
  assert.match(source, /\.getRegistrationSession\(\{ verificationToken \}\)/);
});

test("verify email uses backend registration session recovery and forwards onboarding token in the URL", () => {
  const filePath = path.join(import.meta.dirname, "VerifyEmail.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /\.getRegistrationSession\(\{ verificationToken \}\)/);
  assert.match(
    source,
    /buildOnboardingPath\("\/onboarding\/select-plan", \{\s*onboardingToken: response\.onboardingToken,/s,
  );
  assert.match(
    source,
    /buildOnboardingPath\("\/onboarding\/register", \{\s*verificationToken,/s,
  );
  assert.doesNotMatch(source, /onboardingStorage\.getUser\(/);
});

test("active onboarding pages preserve onboarding token in navigation and do not rely on persisted store fallback", () => {
  const selectPlanSource = fs.readFileSync(
    path.join(import.meta.dirname, "SelectPlan.tsx"),
    "utf8",
  );
  const overviewSource = fs.readFileSync(
    path.join(import.meta.dirname, "Overview.tsx"),
    "utf8",
  );
  const successSource = fs.readFileSync(
    path.join(import.meta.dirname, "Success.tsx"),
    "utf8",
  );

  assert.match(
    selectPlanSource,
    /!\[3, 4\]\.includes\(resumeData\.currentStep\)/,
  );
  assert.match(
    selectPlanSource,
    /buildOnboardingPath\("\/onboarding\/overview", \{\s*onboardingToken: effectiveToken,/s,
  );
  assert.doesNotMatch(selectPlanSource, /useOnboardingStore\(/);

  assert.match(
    overviewSource,
    /const shouldSyncPlanSelection = !hasMatchingResumePlan\(/,
  );
  assert.match(
    overviewSource,
    /planId: selectedPlan\.id,\s*durationMonths: selectedPlan\.durationMonths,/s,
  );
  assert.match(
    overviewSource,
    /buildOnboardingPath\("\/onboarding\/select-plan", \{\s*onboardingToken: effectiveToken,/s,
  );
  assert.match(
    overviewSource,
    /buildOnboardingPath\("\/onboarding\/success", \{\s*onboardingToken: effectiveToken,/s,
  );
  assert.doesNotMatch(overviewSource, /useOnboardingStore\(/);

  assert.match(
    successSource,
    /const resolvedStatus = status \?\? resumeData\?\.payment \?\? null/,
  );
  assert.match(successSource, /Retry Payment/);
  assert.match(
    successSource,
    /planId: selectedPlan\.id,\s*durationMonths: selectedPlan\.durationMonths,/s,
  );
  assert.match(
    successSource,
    /buildOnboardingPath\(targetPath, \{\s*onboardingToken: effectiveToken,/s,
  );
  assert.doesNotMatch(successSource, /useOnboardingStore\(/);
});
