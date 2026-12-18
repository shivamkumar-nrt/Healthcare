"use client";

import { useCallback, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BloodBankTestingUnitsTab } from "./BloodBankTestingUnitsTab";
import { BloodBankTestingAllTestsTab } from "./BloodBankTestingAllTestsTab";
import { BloodBankTestingUnitSheet } from "./BloodBankTestingUnitSheet";

export function BloodBankTestingPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [tab, setTab] = useState("units");
  const [reloadKey, setReloadKey] = useState(0);
  const [openUnitId, setOpenUnitId] = useState<string | null>(null);

  const bump = useCallback(() => setReloadKey((key) => key + 1), []);

  return (
    <>
      <PageHeader
        title="Testing"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Testing" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={bump}
        reloadTooltip="Refresh"
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="units">Units awaiting testing</TabsTrigger>
            <TabsTrigger value="tests">All tests</TabsTrigger>
          </TabsList>
          <TabsContent value="units" className="mt-4">
            <BloodBankTestingUnitsTab reloadKey={reloadKey} onOpenUnit={setOpenUnitId} />
          </TabsContent>
          <TabsContent value="tests" className="mt-4">
            <BloodBankTestingAllTestsTab reloadKey={reloadKey} onOpenUnit={setOpenUnitId} />
          </TabsContent>
        </Tabs>
      </div>

      <BloodBankTestingUnitSheet
        unitId={openUnitId}
        onClose={() => setOpenUnitId(null)}
        onChanged={bump}
      />
    </>
  );
}
