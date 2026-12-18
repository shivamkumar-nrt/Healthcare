"use client";

import { useMemo } from "react";
import { AlertTriangle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { canAccessTenantPath } from "@/lib/tenant-permissions";
import { setupFallbackText, type SetupLink } from "./setup-links";

/** Whether the signed-in user may open a tenant path: the same check the route guard and menu run. */
export function useCanOpenTenantPath(path: string): boolean {
  const { permissionSlugs, planFeatureSlugs, navigationManifest } = useAuth();
  return useMemo(
    () => canAccessTenantPath(navigationManifest, path, permissionSlugs, planFeatureSlugs),
    [navigationManifest, path, permissionSlugs, planFeatureSlugs],
  );
}

/**
 * Says that a master list an IPD step depends on is empty, and takes the user
 * to the screen where it is filled in. The link is offered only to someone the
 * route guard would let in (the same check the menu runs); anyone else is told
 * who to ask, so the button never leads to an "access denied" bounce.
 */
export function SetupRequiredNotice({
  message,
  link,
  compact = false,
  className = "",
}: {
  /** What is missing and what it blocks, e.g. "No pharmacy is set up for Chirayu-1." */
  message: string;
  link: SetupLink;
  /** Tighter spacing for use inside a dialog or under a field. */
  compact?: boolean;
  className?: string;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const canOpen = useCanOpenTenantPath(link.path);

  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300 ${
        compact ? "px-2.5 py-1.5 text-xs" : "px-3 py-2 text-xs"
      } ${className}`}
    >
      <p className="flex min-w-0 flex-1 items-start gap-2">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>
          {message} {canOpen ? null : setupFallbackText(link)}
        </span>
      </p>
      {canOpen ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 shrink-0 border-amber-300 bg-white px-2.5 text-xs text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-transparent dark:text-amber-200"
          onClick={() => navigateTo(link.path)}
        >
          {link.label}
          <ArrowRight className="ml-1 h-3.5 w-3.5" />
        </Button>
      ) : null}
    </div>
  );
}
