"use client";

import { Package, Users, HardDrive, Calendar, DollarSign, TrendingUp, CheckCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription } from "@/components/ui/sheet";
import type { PlanEntity } from "@/services/plans.service";
import { useTheme } from "@/contexts/ThemeContext";

interface QuickViewPlanProps {
  plan: PlanEntity | null;
  open: boolean;
  onClose: () => void;
  onViewFull: (planId: string) => void;
}

export function QuickViewPlan({ plan, open, onClose, onViewFull }: QuickViewPlanProps) {
  const { currencySymbol } = useTheme();
  if (!plan) return null;

  const getStatusBadge = (status: string) => {
    const variants: Record<string, { variant: "default" | "secondary" | "destructive" | "outline"; className: string }> = {
      active: { variant: "default", className: "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20" },
      inactive: { variant: "secondary", className: "bg-gray-500/10 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20" },
    };
    return variants[status] || variants.active;
  };

  const status = plan.isActive ? "active" : "inactive";
  const badgeConfig = getStatusBadge(status);
  const createdDate = plan.createdAt ? new Date(plan.createdAt).toISOString().slice(0, 10) : "N/A";
  const users = Number(plan.usersLimit ?? 0);
  const storage =
    plan.storageLimitGb === null || plan.storageLimitGb === -1
      ? "Unlimited"
      : `${plan.storageLimitGb} GB`;
  const price = Number(plan.basePrice || 0);
  const revenue = `${currencySymbol}${Number(plan.totalRevenue || 0).toLocaleString()}`;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        {/* Fixed Header */}
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {plan.name}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of plan details
          </SheetDescription>
        </SheetHeader>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            {/* Plan Profile - Centered */}
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="w-16 h-16 rounded-xl flex items-center justify-center mb-3 text-white font-bold text-2xl"
                style={{ backgroundColor: plan.color }}
              >
                {plan.name.charAt(0)}
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {plan.name}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                {plan.description || "-"}
              </p>
              <Badge variant={badgeConfig.variant} className={badgeConfig.className}>
                {status === "active" ? (
                  <CheckCircle className="w-3 h-3 mr-1" />
                ) : (
                  <Package className="w-3 h-3 mr-1" />
                )}
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </Badge>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <TrendingUp className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Subscriptions
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {Number(plan.totalSubscriptions ?? 0).toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Revenue
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {revenue}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    User Limit
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {users.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <HardDrive className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Storage
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {storage}
                  </p>
                </div>
              </div>
            </div>

            {/* Details */}
            <div className="pt-6 border-t border-gray-200 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                Plan Details
              </h4>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Pricing
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {currencySymbol}
                      {price}/{plan.billingCycle || "N/A"}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Created Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {createdDate}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="p-6 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0 bg-white dark:bg-black">
          <Button
            className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
            onClick={() => onViewFull(plan.id)}
          >
            View Full Details
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
