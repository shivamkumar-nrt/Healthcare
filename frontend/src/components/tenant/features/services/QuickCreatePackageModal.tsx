"use client";

import { useMemo } from "react";
import {
  TenantDashboardContext,
  useTenantDashboardContext,
  type TenantDashboardContextValue,
} from "@/components/tenant/dashboard/tenant-dashboard-context";
import { RouteModalShellContext } from "@/components/tenant/dashboard/route-modal-shell";
import { RouteModal } from "@/components/tenant/features/calendar/RouteModal";
import { AddPackagePage } from "@/components/tenant/features/procedures/AddPackagePage";

/**
 * The Procedure Master's New Package screen, opened over a booking.
 *
 * The same screen rather than a second form, so a package built mid-booking is
 * priced exactly as one built in Procedure Master. It is a routed screen and
 * navigates for its own endings (Cancel, a failed load); opened from here every
 * one of those just closes the modal, so the booking underneath stays put.
 * Mounted only while open: it needs the dashboard context, which a picker used
 * outside the dashboard does not have.
 */
export function QuickCreatePackageModal({
  initialName,
  onClose,
  onCreated,
}: {
  initialName?: string;
  onClose: () => void;
  onCreated: (packageId: string) => void;
}) {
  const dashboard = useTenantDashboardContext();
  const createDashboard = useMemo<TenantDashboardContextValue>(
    () => ({ ...dashboard, navigateTo: onClose, goBack: onClose }),
    [dashboard, onClose],
  );
  const createShell = useMemo(
    () => ({ close: onClose, back: onClose, depth: 1 }),
    [onClose],
  );

  return (
    <RouteModal
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      // The real route, which RouteModal checks permissions against — a user
      // who may not create packages is refused here as they would be at the URL.
      path="/procedure-master/packages/add"
      title="New Package"
      size="wide"
    >
      <RouteModalShellContext.Provider value={createShell}>
        <TenantDashboardContext.Provider value={createDashboard}>
          <AddPackagePage initialName={initialName} onCreated={onCreated} />
        </TenantDashboardContext.Provider>
      </RouteModalShellContext.Provider>
    </RouteModal>
  );
}
