"use client";

import { useCallback, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useBloodBankCan } from "./blood-bank-ui";
import { BloodBankReactionCreateDialog } from "./BloodBankReactionCreateDialog";
import { BloodBankReactionsTab } from "./BloodBankReactionsTab";
import { BloodBankTransfusionStartDialog } from "./BloodBankTransfusionStartDialog";
import { BloodBankTransfusionsTab } from "./BloodBankTransfusionsTab";
import { parseTransfusionTab, TRANSFUSION_PERMISSIONS } from "./transfusion.helpers";

export function BloodBankTransfusionPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const searchParams = useSearchParams();
  const canSeeReactions = can(TRANSFUSION_PERMISSIONS.reactionRead);
  const requested = parseTransfusionTab(searchParams.get("tab"));
  const tab = requested === "reactions" && !canSeeReactions ? "transfusions" : requested;

  const reloadRef = useRef<(() => void) | null>(null);
  const registerReload = useCallback((reload: () => void) => {
    reloadRef.current = reload;
  }, []);
  const [reloading, setReloading] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [reactionOpen, setReactionOpen] = useState(false);
  const [reactionTransfusionId, setReactionTransfusionId] = useState<string | null>(null);

  const reload = () => {
    setReloading(true);
    reloadRef.current?.();
    window.setTimeout(() => setReloading(false), 600);
  };

  const changeTab = (next: string) =>
    navigateTo(`/blood-bank/transfusions?tab=${next}`, { replace: true });

  const openReaction = useCallback((transfusionId: string | null) => {
    setReactionTransfusionId(transfusionId);
    setReactionOpen(true);
  }, []);

  const actions =
    tab === "transfusions" && can(TRANSFUSION_PERMISSIONS.create)
      ? [
          {
            label: "Start transfusion",
            icon: Plus,
            onClick: () => setStartOpen(true),
            variant: "primary" as const,
          },
        ]
      : tab === "reactions" && can(TRANSFUSION_PERMISSIONS.reactionCreate)
        ? [
            {
              label: "Report reaction",
              icon: Plus,
              onClick: () => openReaction(null),
              variant: "primary" as const,
            },
          ]
        : [];

  return (
    <>
      <PageHeader
        title="Transfusions"
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Transfusions" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={reloading}
        reloadTooltip="Refresh"
        actions={actions}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <Tabs value={tab} onValueChange={changeTab}>
          <TabsList>
            <TabsTrigger value="transfusions">Transfusions</TabsTrigger>
            {canSeeReactions ? <TabsTrigger value="reactions">Reactions</TabsTrigger> : null}
          </TabsList>
        </Tabs>

        {tab === "reactions" ? (
          <BloodBankReactionsTab registerReload={registerReload} />
        ) : (
          <BloodBankTransfusionsTab
            registerReload={registerReload}
            onReportReaction={(transfusion) => openReaction(transfusion.id)}
          />
        )}
      </div>

      {startOpen ? (
        <BloodBankTransfusionStartDialog
          onClose={() => setStartOpen(false)}
          onDone={() => {
            setStartOpen(false);
            reloadRef.current?.();
          }}
        />
      ) : null}
      {reactionOpen ? (
        <BloodBankReactionCreateDialog
          initialTransfusionId={reactionTransfusionId}
          onClose={() => setReactionOpen(false)}
          onDone={() => {
            setReactionOpen(false);
            // The reported transfusion moves to REACTION and a new reaction row exists.
            reloadRef.current?.();
          }}
        />
      ) : null}
    </>
  );
}
