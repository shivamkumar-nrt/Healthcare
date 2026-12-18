"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import {
  Building2,
  CalendarCheck2,
  ChevronDown,
  CheckCircle2,
  CreditCard,
  ShieldCheck,
  Stethoscope,
  UserPlus,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/components/ui/utils";
import type {
  NormalizedTenantSetupGuideData,
  NormalizedTenantSetupGuideStep,
} from "./tenant-setup-guide.helpers";

const stepMeta: Record<
  NormalizedTenantSetupGuideStep["id"],
  { icon: typeof Building2; ctaLabel: string }
> = {
  basic_setup: { icon: CreditCard, ctaLabel: "Configure payment" },
  branch: { icon: Building2, ctaLabel: "Create branch" },
  department: { icon: Building2, ctaLabel: "Manage departments" },
  roles: { icon: ShieldCheck, ctaLabel: "Review roles" },
  staff: { icon: Users, ctaLabel: "Add staff" },
  schedule: { icon: Stethoscope, ctaLabel: "Create schedule" },
  patient: { icon: UserPlus, ctaLabel: "Add patient" },
  booking: { icon: CalendarCheck2, ctaLabel: "Create booking" },
};

function getStepCountLabel(step: NormalizedTenantSetupGuideStep) {
  const currentCount = Math.min(step.count, step.targetCount);
  return `${currentCount}/${step.targetCount}`;
}

export function TenantSetupGuideCard({
  guide,
  onNavigate,
  className,
  headerActions,
}: {
  guide: NormalizedTenantSetupGuideData;
  onNavigate: (path: string) => void;
  className?: string;
  headerActions?: ReactNode;
}) {
  const [expandedStepId, setExpandedStepId] = useState<
    NormalizedTenantSetupGuideStep["id"] | null
  >(guide.firstIncompleteRequiredStepId);

  const steps = guide.steps;
  const activeExpandedStepId =
    expandedStepId &&
    steps.some((step) => step.id === expandedStepId && !step.isCompleted)
      ? expandedStepId
      : guide.firstIncompleteRequiredStepId;

  return (
    <div
      className={cn(
        "rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black",
        className,
      )}
    >
      <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              Setup guide
            </h3>
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
              {guide.completedRequiredSteps} of {guide.totalRequiredSteps}{" "}
              completed
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge className="border-0 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] dark:bg-[var(--brand-primary)]/15">
              {guide.progressPercent}%
            </Badge>
            {headerActions}
          </div>
        </div>
        <Progress
          value={guide.progressPercent}
          className="mt-3 h-1.5 bg-gray-100 dark:bg-zinc-800 [&_[data-slot=progress-indicator]]:bg-[var(--brand-primary)]"
        />
      </div>

      <div className="divide-y divide-gray-100 dark:divide-zinc-800/60">
        {steps.map((step) => {
          const meta = stepMeta[step.id];
          const StepIcon = meta.icon;
          const isExpanded =
            !step.isCompleted && activeExpandedStepId === step.id;

          return (
            <div key={step.id} className="px-4 py-3">
              <button
                type="button"
                className="flex w-full items-start gap-3 text-left"
                onClick={() =>
                  setExpandedStepId((current) =>
                    current === step.id && !step.isCompleted ? null : step.id,
                  )
                }
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg ${
                    step.isCompleted
                      ? "bg-green-100 text-green-600 dark:bg-green-900/20 dark:text-green-400"
                      : "bg-gray-100 text-[var(--brand-primary)] dark:bg-zinc-900 dark:text-[#6ec2de]"
                  }`}
                >
                  {step.isCompleted ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <StepIcon className="h-4 w-4" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p
                      className={cn(
                        "text-sm text-gray-900 dark:text-white",
                        step.isCompleted &&
                          "line-through text-gray-500 dark:text-zinc-400",
                      )}
                      style={{ fontWeight: 500 }}
                    >
                      {step.title}
                    </p>
                    {step.isOptional ? (
                      <Badge
                        variant="outline"
                        className="border-gray-200 text-[0.625rem] text-gray-500 dark:border-zinc-700 dark:text-zinc-400"
                      >
                        Optional
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    {step.isCompleted
                      ? "Completed"
                      : `${getStepCountLabel(step)} complete`}
                  </p>
                </div>

                <ChevronDown
                  className={`mt-1 h-4 w-4 flex-shrink-0 text-gray-400 transition-transform ${
                    isExpanded ? "rotate-180" : ""
                  }`}
                />
              </button>

              {isExpanded ? (
                <div className="ml-11 mt-3">
                  <p className="text-xs leading-5 text-gray-600 dark:text-zinc-400">
                    {step.description}
                  </p>
                  <Button
                    size="sm"
                    className="mt-3 h-8 bg-[var(--brand-primary)] text-white hover:bg-[#1f86ac]"
                    onClick={() => onNavigate(step.ctaPath)}
                  >
                    {meta.ctaLabel}
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
