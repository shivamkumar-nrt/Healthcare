"use client";

import { useSearchParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BloodBankSettingsBanksTab } from "./BloodBankSettingsBanksTab";
import { BloodBankSettingsGeneralTab } from "./BloodBankSettingsGeneralTab";
import { BloodBankSettingsMastersTab } from "./BloodBankSettingsMastersTab";
import { BloodBankSettingsRulesTab } from "./BloodBankSettingsRulesTab";
import { useBloodBankCan } from "./blood-bank-ui";
import { parseSettingsTab } from "./settings.helpers";

export function BloodBankSettingsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const searchParams = useSearchParams();
  const canEdit = can("tenant:blood_bank.settings:update");
  const canSeeBanks = can("tenant:blood_bank.facility:read");
  const tab = parseSettingsTab(searchParams.get("tab"), canSeeBanks);

  const changeTab = (next: string) =>
    navigateTo(`/blood-bank/settings?tab=${next}`, { replace: true });

  return (
    <>
      <PageHeader
        title="Blood Bank Settings"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Settings" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className="px-4 pb-6 pt-4">
        <Tabs value={tab} onValueChange={changeTab} className="space-y-4">
          <TabsList>
            <TabsTrigger value="general">General</TabsTrigger>
            {canSeeBanks ? (
              <TabsTrigger value="banks">Blood banks</TabsTrigger>
            ) : null}
            <TabsTrigger value="masters">Masters</TabsTrigger>
            <TabsTrigger value="rules">Donation interval rules</TabsTrigger>
          </TabsList>
          <TabsContent value="general">
            <BloodBankSettingsGeneralTab canEdit={canEdit} />
          </TabsContent>
          {canSeeBanks ? (
            <TabsContent value="banks">
              <BloodBankSettingsBanksTab />
            </TabsContent>
          ) : null}
          <TabsContent value="masters">
            <BloodBankSettingsMastersTab canEdit={canEdit} />
          </TabsContent>
          <TabsContent value="rules">
            <BloodBankSettingsRulesTab canEdit={canEdit} />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
