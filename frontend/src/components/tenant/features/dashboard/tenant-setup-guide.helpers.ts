import type { TenantDashboardSetupGuideResponse } from "@/services/tenant-dashboard.service";

export interface NormalizedTenantSetupGuideStep {
  id:
    | "basic_setup"
    | "branch"
    | "department"
    | "roles"
    | "staff"
    | "schedule"
    | "patient"
    | "booking";
  title: string;
  description: string;
  isCompleted: boolean;
  isOptional: boolean;
  count: number;
  targetCount: number;
  ctaPath: string;
}

export interface NormalizedTenantSetupGuideData {
  isHidden: boolean;
  isComplete: boolean;
  completedRequiredSteps: number;
  totalRequiredSteps: number;
  progressPercent: number;
  firstIncompleteRequiredStepId: NormalizedTenantSetupGuideStep["id"] | null;
  steps: NormalizedTenantSetupGuideStep[];
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  const parsed = Number.parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeTenantSetupGuideData(
  input?: TenantDashboardSetupGuideResponse | null,
): NormalizedTenantSetupGuideData {
  const steps = Array.isArray(input?.steps)
    ? input.steps.map((step) => ({
        id: step?.id ?? "branch",
        title: step?.title ?? "",
        description: step?.description ?? "",
        isCompleted: Boolean(step?.isCompleted),
        isOptional: Boolean(step?.isOptional),
        count: toFiniteNumber(step?.count),
        targetCount: Math.max(1, toFiniteNumber(step?.targetCount)),
        ctaPath: step?.ctaPath ?? "",
      }))
    : [];

  const requiredSteps = steps.filter((step) => !step.isOptional);
  const completedRequiredSteps = requiredSteps.filter(
    (step) => step.isCompleted,
  ).length;
  const totalRequiredSteps = requiredSteps.length;
  const firstIncompleteRequiredStepId =
    requiredSteps.find((step) => !step.isCompleted)?.id ?? null;

  return {
    isHidden: Boolean(input?.isHidden),
    isComplete:
      totalRequiredSteps > 0 && completedRequiredSteps === totalRequiredSteps,
    completedRequiredSteps,
    totalRequiredSteps,
    progressPercent:
      totalRequiredSteps > 0
        ? Math.round((completedRequiredSteps / totalRequiredSteps) * 100)
        : 0,
    firstIncompleteRequiredStepId,
    steps,
  };
}

export function canViewTenantSetupGuide(
  can: (feature: string, action?: string | string[]) => boolean,
): boolean {
  const canManageSetup =
    can("settings.general", ["read", "update"]) ||
    can("settings.payment-gateway", ["read", "update"]) ||
    can("settings.security", ["read", "update"]) ||
    can("branches", ["read", "create", "update"]) ||
    can("departments", ["read", "create", "update"]) ||
    can("role", ["read", "create", "update"]) ||
    can("staff", ["read", "create", "update"]) ||
    can("schedule", ["read", "create", "update"]);

  return can("dashboard", "read") && canManageSetup;
}

export function shouldShowTenantSetupGuide(
  guide: NormalizedTenantSetupGuideData | null | undefined,
): boolean {
  if (!guide) {
    return false;
  }

  return !guide.isHidden && !guide.isComplete && guide.totalRequiredSteps > 0;
}
