"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardList, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { TenantSetupGuideCard } from "@/components/tenant/features/dashboard/TenantSetupGuideCard";
import {
  canViewTenantSetupGuide,
  normalizeTenantSetupGuideData,
  shouldShowTenantSetupGuide,
  type NormalizedTenantSetupGuideData,
} from "@/components/tenant/features/dashboard/tenant-setup-guide.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { tenantDashboardService } from "@/services/tenant-dashboard.service";

export function TenantSetupGuideFloatingWidget() {
  const { can, permissionsLoading } = useAuth();
  const { navigateTo } = useTenantDashboardContext();
  const [guide, setGuide] = useState<NormalizedTenantSetupGuideData | null>(
    null,
  );
  const [isOpen, setIsOpen] = useState(true);
  const latestGuideRef = useRef<NormalizedTenantSetupGuideData | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const isMountedRef = useRef(true);
  const canManageSetup = useMemo(
    () => !permissionsLoading && canViewTenantSetupGuide(can),
    [can, permissionsLoading],
  );

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    };
  }, []);

  useEffect(() => {
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;

    if (!canManageSetup) {
      latestGuideRef.current = null;
      queueMicrotask(() => {
        if (isMountedRef.current) {
          setGuide(null);
        }
      });
      return;
    }

    unsubscribeRef.current = tenantDashboardService.subscribeToSetupGuideStream(
      (snapshot) => {
        if (!isMountedRef.current) {
          return;
        }

        const nextGuide = normalizeTenantSetupGuideData(snapshot);
        const previousGuide = latestGuideRef.current;
        const hasProgressAdvanced =
          nextGuide.completedRequiredSteps >
          (previousGuide?.completedRequiredSteps ?? 0);
        const hasUnlockedNextStep =
          previousGuide?.firstIncompleteRequiredStepId !==
          nextGuide.firstIncompleteRequiredStepId;

        if (hasProgressAdvanced || hasUnlockedNextStep) {
          setIsOpen(true);
        }

        latestGuideRef.current = nextGuide;
        setGuide(nextGuide);

        if (nextGuide.isHidden) {
          unsubscribeRef.current?.();
          unsubscribeRef.current = null;
        }
      },
    );

    return () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    };
  }, [canManageSetup]);

  const shouldShowGuide = shouldShowTenantSetupGuide(guide);

  if (!canManageSetup || !shouldShowGuide || !guide) {
    return null;
  }

  if (!isOpen) {
    return (
      <div className="pointer-events-none fixed bottom-4 right-4 z-40 sm:bottom-5 sm:right-5">
        <Button
          type="button"
          onClick={() => setIsOpen(true)}
          className="pointer-events-auto h-11 rounded-full border border-gray-200 bg-white px-4 text-gray-900 shadow-lg hover:bg-gray-50 dark:border-zinc-800 dark:bg-black dark:text-white dark:hover:bg-zinc-900"
        >
          <ClipboardList className="mr-2 h-4 w-4 text-[var(--brand-primary)]" />
          <span className="mr-2">Setup guide</span>
          <span className="text-xs text-[var(--brand-primary)]">
            {guide.completedRequiredSteps}/{guide.totalRequiredSteps}
          </span>
        </Button>
      </div>
    );
  }

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-40 w-[min(360px,calc(100vw-1rem))] sm:bottom-5 sm:right-5 sm:w-[360px]">
      <div className="pointer-events-auto max-h-[min(70vh,640px)] overflow-y-auto rounded-2xl shadow-2xl">
        <TenantSetupGuideCard
          guide={guide}
          className="overflow-hidden rounded-2xl"
          headerActions={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-white"
              onClick={() => setIsOpen(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          }
          onNavigate={(path) => {
            setIsOpen(false);
            navigateTo(path);
          }}
        />
      </div>
    </div>
  );
}
