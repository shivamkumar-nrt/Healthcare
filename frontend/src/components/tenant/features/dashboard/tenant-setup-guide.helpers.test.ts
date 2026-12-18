import assert from "node:assert/strict";
import test from "node:test";
import {
  canViewTenantSetupGuide,
  normalizeTenantSetupGuideData,
  shouldShowTenantSetupGuide,
} from "./tenant-setup-guide.helpers.ts";

test("normalizeTenantSetupGuideData excludes optional steps from progress", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: false,
    isComplete: false,
    completedRequiredSteps: 2,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "basic_setup",
        title: "Basic setup",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/settings/payment-gateway",
      },
      {
        id: "branch",
        title: "Create branch",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/branches/new",
      },
      {
        id: "roles",
        title: "Review roles",
        description: "desc",
        isCompleted: true,
        isOptional: true,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/roles",
      },
      {
        id: "department",
        title: "Create department",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/departments",
      },
      {
        id: "staff",
        title: "Create staff",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/administration/staff/create",
      },
      {
        id: "schedule",
        title: "Create schedule",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/administration/schedules/create",
      },
      {
        id: "patient",
        title: "Add patient",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/patients/all-patients/create",
      },
      {
        id: "booking",
        title: "Create booking",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/opd/appointments/create",
      },
    ],
  });

  assert.equal(result.completedRequiredSteps, 2);
  assert.equal(result.totalRequiredSteps, 7);
  assert.equal(result.progressPercent, 29);
});

test("normalizeTenantSetupGuideData picks the first incomplete required step", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: false,
    isComplete: false,
    completedRequiredSteps: 0,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "basic_setup",
        title: "Basic setup",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/settings/payment-gateway",
      },
      {
        id: "branch",
        title: "Create branch",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/branches/new",
      },
      {
        id: "department",
        title: "Create department",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/administration/departments",
      },
      {
        id: "roles",
        title: "Review roles",
        description: "desc",
        isCompleted: false,
        isOptional: true,
        count: 0,
        targetCount: 1,
        ctaPath: "/administration/roles",
      },
    ],
  });

  assert.equal(result.firstIncompleteRequiredStepId, "basic_setup");
});

test("normalizeTenantSetupGuideData keeps patient before booking in required flow", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: false,
    isComplete: false,
    completedRequiredSteps: 5,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "basic_setup",
        title: "Basic setup",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/settings/payment-gateway",
      },
      {
        id: "branch",
        title: "Create branch",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/branches/new",
      },
      {
        id: "department",
        title: "Create department",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/departments",
      },
      {
        id: "staff",
        title: "Create staff",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/staff/create",
      },
      {
        id: "schedule",
        title: "Create schedule",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/schedules/create",
      },
      {
        id: "patient",
        title: "Add patient",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/patients/all-patients/create",
      },
      {
        id: "booking",
        title: "Create booking",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/opd/appointments/create",
      },
    ],
  });

  assert.equal(result.firstIncompleteRequiredStepId, "patient");
});

test("shouldShowTenantSetupGuide hides fully completed guides", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: false,
    isComplete: true,
    completedRequiredSteps: 7,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "basic_setup",
        title: "Basic setup",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/settings/payment-gateway",
      },
      {
        id: "branch",
        title: "Create branch",
        description: "desc",
        isCompleted: true,
        isOptional: false,
        count: 1,
        targetCount: 1,
        ctaPath: "/administration/branches/new",
      },
    ],
  });

  assert.equal(shouldShowTenantSetupGuide(result), false);
});

test("normalizeTenantSetupGuideData accepts basic setup as the first required step", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: false,
    isComplete: false,
    completedRequiredSteps: 0,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "basic_setup",
        title: "Basic setup",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/settings/payment-gateway",
      },
      {
        id: "branch",
        title: "Create branch",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/administration/branches/new",
      },
    ],
  });

  assert.equal(result.steps[0]?.id, "basic_setup");
  assert.equal(result.firstIncompleteRequiredStepId, "basic_setup");
});

test("shouldShowTenantSetupGuide hides guides flagged as hidden", () => {
  const result = normalizeTenantSetupGuideData({
    isHidden: true,
    isComplete: false,
    completedRequiredSteps: 6,
    totalRequiredSteps: 7,
    steps: [
      {
        id: "booking",
        title: "Create booking",
        description: "desc",
        isCompleted: false,
        isOptional: false,
        count: 0,
        targetCount: 1,
        ctaPath: "/opd/appointments/create",
      },
    ],
  });

  assert.equal(shouldShowTenantSetupGuide(result), false);
});

test("canViewTenantSetupGuide allows dashboard users with any setup management permission", () => {
  const granted = new Set(["dashboard:read", "settings.general:read"]);

  const can = (feature: string, action: string | string[] = "read") => {
    const required = Array.isArray(action) ? action : [action];
    return required.some((value) => granted.has(`${feature}:${value}`));
  };

  assert.equal(canViewTenantSetupGuide(can), true);
  assert.equal(
    canViewTenantSetupGuide(
      (feature, action = "read") =>
        feature === "dashboard" && action === "read",
    ),
    false,
  );
});
