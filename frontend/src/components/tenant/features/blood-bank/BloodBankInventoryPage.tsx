"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { bloodBankInventoryService } from "@/services/blood-bank-inventory.service";
import { BloodBankInventoryComponentsTab } from "./BloodBankInventoryComponentsTab";
import { BloodBankInventoryProcessDialog } from "./BloodBankInventoryProcessDialog";
import { BloodBankInventoryUnitsTab } from "./BloodBankInventoryUnitsTab";
import { useBloodBankCan } from "./blood-bank-ui";
import { INVENTORY_PERMISSIONS, parseInventoryTab } from "./inventory.helpers";

export function BloodBankInventoryPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const searchParams = useSearchParams();
  const tab = parseInventoryTab(searchParams.get("tab"));
  const processUnitParam = searchParams.get("processUnit");
  const canProcess = can(INVENTORY_PERMISSIONS.componentCreate);

  const reloadRef = useRef<(() => void) | null>(null);
  const registerReload = useCallback((reload: () => void) => {
    reloadRef.current = reload;
  }, []);
  const [reloading, setReloading] = useState(false);
  const [processOpen, setProcessOpen] = useState(false);
  const [processUnitId, setProcessUnitId] = useState<string | null>(null);
  const [nearExpiryHours, setNearExpiryHours] = useState<number | null>(null);
  const canReadSettings = can(INVENTORY_PERMISSIONS.settingsRead);

  useEffect(() => {
    if (!canReadSettings) return;
    let cancelled = false;
    bloodBankInventoryService
      .getNearExpiryHours()
      .then((hours) => {
        if (!cancelled) setNearExpiryHours(hours);
      })
      .catch(() => {
        // Only drives the orange tone; expired items are still flagged red.
      });
    return () => {
      cancelled = true;
    };
  }, [canReadSettings]);

  // A scan result deep-links with ?processUnit=<id>: derive the open state from the URL
  // so the dialog opens with that unit preselected.
  const linkedProcessUnit = canProcess ? processUnitParam : null;
  const dialogOpen = processOpen || Boolean(linkedProcessUnit);
  const dialogUnitId = linkedProcessUnit ?? processUnitId;

  const reload = () => {
    setReloading(true);
    reloadRef.current?.();
    window.setTimeout(() => setReloading(false), 600);
  };

  const changeTab = (next: string) =>
    navigateTo(`/blood-bank/inventory?tab=${next}`, { replace: true });

  return (
    <>
      <PageHeader
        title="Blood Inventory"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Inventory" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={reloading}
        reloadTooltip="Refresh inventory"
        actions={
          canProcess
            ? [
                {
                  label: "Process unit",
                  icon: Plus,
                  variant: "primary" as const,
                  onClick: () => {
                    setProcessUnitId(null);
                    setProcessOpen(true);
                  },
                },
              ]
            : []
        }
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            <TabsTrigger value="components">Components</TabsTrigger>
            {can(INVENTORY_PERMISSIONS.componentRead) ? (
              <TabsTrigger value="units">Units</TabsTrigger>
            ) : null}
          </TabsList>
        </Tabs>

        {tab === "units" && can(INVENTORY_PERMISSIONS.componentRead) ? (
          <BloodBankInventoryUnitsTab registerReload={registerReload} />
        ) : (
          <BloodBankInventoryComponentsTab
            registerReload={registerReload}
            nearExpiryHours={nearExpiryHours}
          />
        )}
      </div>

      {dialogOpen ? (
      <BloodBankInventoryProcessDialog
        initialUnitId={dialogUnitId}
        onClose={() => {
          setProcessOpen(false);
          if (linkedProcessUnit) navigateTo("/blood-bank/inventory?tab=components", { replace: true });
        }}
        onProcessed={() => reloadRef.current?.()}
        onOpenComponent={(id) => {
          setProcessOpen(false);
          navigateTo(`/blood-bank/inventory/${id}`);
        }}
      />
      ) : null}
    </>
  );
}
