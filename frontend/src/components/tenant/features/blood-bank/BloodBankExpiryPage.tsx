"use client";

import { useCallback, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Radar } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { bloodBankExpiryService } from "@/services/blood-bank-expiry.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankDisposalRequestDialog } from "./BloodBankDisposalRequestDialog";
import type { PickedTarget } from "./BloodBankDisposalTargetPicker";
import { BloodBankExpiryComponentsTab } from "./BloodBankExpiryComponentsTab";
import { BloodBankExpiryEventsTab } from "./BloodBankExpiryEventsTab";
import { useBloodBankCan } from "./blood-bank-ui";
import {
  EXPIRY_PERMISSIONS,
  EXPIRY_RUN_EXPLANATION,
  EXPIRY_TABS,
  EXPIRY_TAB_LABELS,
  parseExpiryTab,
  summarizeExpiryRun,
} from "./expiry.helpers";

export function BloodBankExpiryPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const searchParams = useSearchParams();
  const tab = parseExpiryTab(searchParams.get("tab"));

  const reloadRef = useRef<(() => void) | null>(null);
  const registerReload = useCallback((reload: () => void) => {
    reloadRef.current = reload;
  }, []);
  const [reloading, setReloading] = useState(false);
  const [runOpen, setRunOpen] = useState(false);
  const [disposalTarget, setDisposalTarget] = useState<PickedTarget | null>(null);

  const reload = () => {
    setReloading(true);
    reloadRef.current?.();
    window.setTimeout(() => setReloading(false), 600);
  };

  const changeTab = (next: string) =>
    navigateTo(`/blood-bank/expiry?tab=${next}`, { replace: true });

  const runDetection = async () => {
    const result = await bloodBankExpiryService.run();
    const summary = summarizeExpiryRun(result);
    if (result.failed > 0) toast.warning(`Detection finished with failures: ${summary}`);
    else toast.success(`Detection finished: ${summary}`);
    reloadRef.current?.();
  };

  return (
    <>
      <PageHeader
        title="Blood Expiry"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Expiry" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={reloading}
        reloadTooltip="Refresh expiry data"
        actions={
          can(EXPIRY_PERMISSIONS.update)
            ? [
                {
                  label: "Run detection now",
                  icon: Radar,
                  variant: "primary" as const,
                  onClick: () => setRunOpen(true),
                },
              ]
            : []
        }
      />

      <div className="space-y-4 px-4 pb-6 pt-4">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Expiry marks stock whose date has passed. It is separate from wastage (volume lost in
          handling) and from disposal (the approved destruction of a unit).
        </p>
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            {EXPIRY_TABS.map((value) => (
              <TabsTrigger key={value} value={value}>
                {EXPIRY_TAB_LABELS[value]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        {tab === "events" ? (
          <BloodBankExpiryEventsTab registerReload={registerReload} />
        ) : (
          <BloodBankExpiryComponentsTab
            key={tab}
            mode={tab}
            registerReload={registerReload}
            onRequestDisposal={setDisposalTarget}
          />
        )}
      </div>

      <BloodBankConfirmDialog
        open={runOpen}
        onOpenChange={setRunOpen}
        title="Run expiry detection now?"
        description={EXPIRY_RUN_EXPLANATION}
        confirmLabel="Run detection"
        destructive={false}
        onConfirm={runDetection}
      />

      {disposalTarget ? (
        <BloodBankDisposalRequestDialog
          preset={disposalTarget}
          onClose={() => setDisposalTarget(null)}
          onCreated={() => {
            setDisposalTarget(null);
            reloadRef.current?.();
          }}
        />
      ) : null}
    </>
  );
}
