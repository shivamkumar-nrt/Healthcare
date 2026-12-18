import assert from "node:assert/strict";
import test from "node:test";

import {
  isSessionAllowedOnHost,
  resolveStaffSessionRequestDecision,
  shouldValidateStaffSessionForPath,
} from "./session-host-guard.ts";

test("allows a tenant session only on its own tenant subdomain", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: "TENANT",
      tenantSlug: "tenant-a",
    }),
    true,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: "TENANT",
      tenantSlug: "tenant-b",
    }),
    false,
  );
});

test("allows a branch tenant session on its branch path under the parent subdomain", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "apollo",
      branchSlug: "indiranagar",
      userType: "TENANT",
      tenantSlug: "indiranagar",
    }),
    true,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "apollo",
      branchSlug: "koramangala",
      userType: "TENANT",
      tenantSlug: "indiranagar",
    }),
    false,
  );
});

test("allows a parent tenant session on child branch paths under its own subdomain", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "apollo",
      branchSlug: "indiranagar",
      userType: "TENANT",
      tenantSlug: "apollo",
    }),
    true,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "gojo",
      branchSlug: "indiranagar",
      userType: "TENANT",
      tenantSlug: "apollo",
    }),
    false,
  );
});

test("blocks admin sessions on tenant subdomains", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: "ADMIN",
      tenantSlug: null,
    }),
    false,
  );
});

test("allows admin sessions only on the admin or root host", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: null,
      userType: "ADMIN",
      tenantSlug: null,
    }),
    true,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "admin",
      userType: "ADMIN",
      tenantSlug: null,
    }),
    true,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "patient",
      userType: "ADMIN",
      tenantSlug: null,
    }),
    false,
  );
});

test("blocks tenant sessions on the admin or root host", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: null,
      userType: "TENANT",
      tenantSlug: "tenant-a",
    }),
    false,
  );
});

test("denies missing tenant slugs and unsupported user types", () => {
  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: "TENANT",
      tenantSlug: null,
    }),
    false,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "patient",
      userType: "TENANT",
      tenantSlug: "tenant-a",
    }),
    false,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: "PATIENT",
      tenantSlug: "tenant-a",
    }),
    false,
  );

  assert.equal(
    isSessionAllowedOnHost({
      currentSubdomain: "tenant-a",
      userType: null,
      tenantSlug: "tenant-a",
    }),
    false,
  );
});

test("validates staff sessions on tenant login and protected routes only", () => {
  assert.equal(shouldValidateStaffSessionForPath("/login", "tenant-a"), true);
  assert.equal(
    shouldValidateStaffSessionForPath("/dashboard/overview", "tenant-a"),
    true,
  );
  assert.equal(
    shouldValidateStaffSessionForPath("/book-appointment", "tenant-a"),
    false,
  );
  assert.equal(shouldValidateStaffSessionForPath("/tenant", "tenant-a"), false);
  assert.equal(
    shouldValidateStaffSessionForPath("/tenant/clinic/about", "tenant-a"),
    false,
  );
  assert.equal(
    shouldValidateStaffSessionForPath("/tenant/dashboard/overview", "tenant-a"),
    true,
  );
  assert.equal(
    shouldValidateStaffSessionForPath("/patient", "tenant-a"),
    false,
  );
  assert.equal(
    shouldValidateStaffSessionForPath("/onboarding/register", "tenant-a"),
    false,
  );
});

test("treats a wrong-tenant session on the login page as logged out", () => {
  const decision = resolveStaffSessionRequestDecision({
    pathname: "/login",
    detectedSubdomain: "tenant-a",
    hasAuthToken: true,
    userType: "TENANT",
    tenantSlug: "tenant-b",
  });

  assert.deepEqual(decision, {
    shouldValidate: true,
    shouldTreatAsAuthenticated: false,
    shouldClearCookie: true,
    requiresPaymentGate: false,
    requiresSubscriptionGate: false,
    tenantStatus: null,
  });
});

test("treats a wrong-tenant session on a protected tenant route as logged out", () => {
  const decision = resolveStaffSessionRequestDecision({
    pathname: "/dashboard/overview",
    detectedSubdomain: "tenant-a",
    hasAuthToken: true,
    userType: "TENANT",
    tenantSlug: "tenant-b",
  });

  assert.deepEqual(decision, {
    shouldValidate: true,
    shouldTreatAsAuthenticated: false,
    shouldClearCookie: true,
    requiresPaymentGate: false,
    requiresSubscriptionGate: false,
    tenantStatus: null,
  });
});

test("marks pending payment tenant sessions for payment gate routing", () => {
  const decision = resolveStaffSessionRequestDecision({
    pathname: "/dashboard/overview",
    detectedSubdomain: "tenant-a",
    hasAuthToken: true,
    userType: "TENANT",
    tenantSlug: "tenant-a",
    tenantStatus: "pending_payment",
    requiresPaymentGate: true,
  });

  assert.deepEqual(decision, {
    shouldValidate: true,
    shouldTreatAsAuthenticated: true,
    shouldClearCookie: false,
    requiresPaymentGate: true,
    requiresSubscriptionGate: false,
    tenantStatus: "pending_payment",
  });
});

test("keeps inactive tenant subscriptions on protected routes for read-only mode", () => {
  const decision = resolveStaffSessionRequestDecision({
    pathname: "/dashboard/overview",
    detectedSubdomain: "tenant-a",
    hasAuthToken: true,
    userType: "TENANT",
    tenantSlug: "tenant-a",
    tenantStatus: "active",
    subscriptionActive: false,
  });

  assert.deepEqual(decision, {
    shouldValidate: true,
    shouldTreatAsAuthenticated: true,
    shouldClearCookie: false,
    requiresPaymentGate: false,
    requiresSubscriptionGate: false,
    tenantStatus: "active",
  });
});

test("does not subscription-gate pending payment tenants", () => {
  const decision = resolveStaffSessionRequestDecision({
    pathname: "/dashboard/overview",
    detectedSubdomain: "tenant-a",
    hasAuthToken: true,
    userType: "TENANT",
    tenantSlug: "tenant-a",
    tenantStatus: "pending_payment",
    subscriptionActive: false,
  });

  assert.equal(decision.requiresSubscriptionGate, false);
});
