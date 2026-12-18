"use client";

import { useCallback, useEffect, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankUnitsService,
  type BloodBankTraceability,
} from "@/services/blood-bank-units.service";
import { BloodBankErrorBanner, BloodBankStatusBadge, useBloodBankCan } from "./blood-bank-ui";
import {
  BloodBankUnitAuditTimeline,
  BloodBankUnitTraceability,
} from "./BloodBankUnitTraceability";
import { BloodBankUnitQrPanel } from "./BloodBankUnitQrPanel";
import { INVENTORY_PERMISSIONS } from "./inventory.helpers";

export function BloodBankUnitPage({ unitId }: { unitId: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const canTrace = can(INVENTORY_PERMISSIONS.qrRead);
  const [data, setData] = useState<BloodBankTraceability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await bloodBankUnitsService.traceability(unitId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load the unit");
    } finally {
      setLoading(false);
    }
  }, [unitId]);

  useEffect(() => {
    if (canTrace) void load();
  }, [canTrace, load]);

  const reload = async () => {
    setReloading(true);
    await load();
    setReloading(false);
  };

  return (
    <>
      <PageHeader
        title={data ? `Unit ${data.unit.unitNumber}` : "Blood unit"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Inventory", onClick: () => navigateTo("/blood-bank/inventory?tab=units") },
          { label: data?.unit.unitNumber ?? "Unit" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={reloading}
        reloadTooltip="Refresh unit"
        showBack
        onBack={() => navigateTo("/blood-bank/inventory?tab=units")}
      />
      <div className="px-4 pt-4 pb-6 space-y-4">
        {!canTrace ? (
          <BloodBankErrorBanner message="You do not have access to unit traceability." />
        ) : null}
        {error ? <BloodBankErrorBanner message={error} /> : null}
        {canTrace && loading ? (
          <div className="space-y-3">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : null}
        {data ? (
          <>
            <div className="flex items-center gap-2">
              <BloodBankStatusBadge status={data.unit.status} />
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Read-only traceability from donor to disposal.
              </span>
            </div>
            <BloodBankUnitQrPanel kind="UNIT" id={unitId} />
            <BloodBankUnitTraceability data={data} />
            <BloodBankUnitAuditTimeline data={data} />
          </>
        ) : null}
      </div>
    </>
  );
}
