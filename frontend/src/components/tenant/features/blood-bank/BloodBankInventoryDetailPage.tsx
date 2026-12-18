"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, Printer, ShieldAlert, ShieldCheck } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankInventoryService,
  type BloodBankInventoryItem,
} from "@/services/blood-bank-inventory.service";
import { bloodBankQrService } from "@/services/blood-bank-qr.service";
import {
  bloodBankUnitsService,
  type BloodBankTraceability,
} from "@/services/blood-bank-units.service";
import {
  BloodBankDetailSection,
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  BloodBankInventoryActionDialogs,
  type InventoryDialogAction,
} from "./BloodBankInventoryActionDialogs";
import { BloodBankUnitAuditTimeline } from "./BloodBankUnitTraceability";
import { BloodBankUnitQrPanel } from "./BloodBankUnitQrPanel";
import {
  describeTimeLeft,
  formatDateTime,
  formatVolume,
  humanizeStatus,
  TONE_STYLES,
} from "./blood-bank.helpers";
import {
  expiryToneFor,
  getInventoryRowActions,
  INVENTORY_PERMISSIONS,
} from "./inventory.helpers";

export function BloodBankInventoryDetailPage({ componentId }: { componentId: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const canTrace = can(INVENTORY_PERMISSIONS.qrRead);
  const [item, setItem] = useState<BloodBankInventoryItem | null>(null);
  const [trace, setTrace] = useState<BloodBankTraceability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [reloading, setReloading] = useState(false);
  const [dialog, setDialog] = useState<InventoryDialogAction | null>(null);
  const [nearExpiryHours, setNearExpiryHours] = useState<number | null>(null);
  const canReadSettings = can(INVENTORY_PERMISSIONS.settingsRead);

  const load = useCallback(async () => {
    setError(null);
    setTraceError(null);
    try {
      const loaded = await bloodBankInventoryService.get(componentId);
      setItem(loaded);
      setNow(new Date());
      if (canTrace) {
        try {
          setTrace(await bloodBankUnitsService.traceability(loaded.unitId));
        } catch (caught) {
          setTraceError(caught instanceof Error ? caught.message : "Failed to load the unit timeline");
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load the component");
    } finally {
      setLoading(false);
    }
  }, [componentId, canTrace]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!canReadSettings) return;
    bloodBankInventoryService
      .getNearExpiryHours()
      .then(setNearExpiryHours)
      .catch(() => {
        // Only drives the orange tone; expiry itself still shows red.
      });
  }, [canReadSettings]);

  const actions = item ? getInventoryRowActions(item.status, can) : [];
  const expiryColor = item
    ? TONE_STYLES[expiryToneFor(item.expiresAt, nearExpiryHours, now)].color
    : undefined;

  const reload = async () => {
    setReloading(true);
    await load();
    setReloading(false);
  };

  return (
    <>
      <PageHeader
        title={item ? `Component ${item.componentNumber}` : "Component"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Inventory", onClick: () => navigateTo("/blood-bank/inventory") },
          { label: item?.componentNumber ?? "Component" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={reload}
        isReloading={reloading}
        reloadTooltip="Refresh component"
        showBack
        onBack={() => navigateTo("/blood-bank/inventory")}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        {error ? <BloodBankErrorBanner message={error} /> : null}
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        ) : item ? (
          <>
            <Card className="p-0 overflow-hidden">
              <BloodBankDetailSection title="Component" description="Stock-keeping item processed from a unit.">
                <div className="flex flex-wrap items-center gap-2 mb-4">
                  <BloodBankStatusBadge status={item.status} />
                  <BloodGroupBadge group={item.bloodGroup} />
                  {actions.includes("quarantine") ? (
                    <Button size="sm" variant="outline" onClick={() => setDialog("quarantine")}>
                      <ShieldAlert className="w-3.5 h-3.5 mr-1.5" /> Quarantine
                    </Button>
                  ) : null}
                  {actions.includes("release") ? (
                    <Button size="sm" variant="outline" onClick={() => setDialog("release")}>
                      <ShieldCheck className="w-3.5 h-3.5 mr-1.5" /> Release from quarantine
                    </Button>
                  ) : null}
                  {actions.includes("move") ? (
                    <Button size="sm" variant="outline" onClick={() => setDialog("move")}>
                      <ArrowRightLeft className="w-3.5 h-3.5 mr-1.5" /> Move location
                    </Button>
                  ) : null}
                  {actions.includes("label") ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => bloodBankQrService.openComponentLabelPdf(item.id)}
                    >
                      <Printer className="w-3.5 h-3.5 mr-1.5" /> Print label
                    </Button>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                  <BloodBankField label="Component number" value={item.componentNumber} />
                  <BloodBankField label="Type" value={item.componentCode} />
                  <BloodBankField
                    label="Parent unit"
                    value={
                      canTrace ? (
                        <button
                          className="hover:underline"
                          onClick={() => navigateTo(`/blood-bank/inventory/units/${item.unitId}`)}
                        >
                          {item.unitNumber ?? "View unit"}
                        </button>
                      ) : (
                        (item.unitNumber ?? "—")
                      )
                    }
                  />
                  <BloodBankField label="Donor number" value={item.donorNumber ?? "—"} />
                  <BloodBankField label="Volume" value={formatVolume(item.volumeMl)} />
                  <BloodBankField label="Collected" value={formatDateTime(item.collectedAt)} />
                  <BloodBankField label="Processed" value={formatDateTime(item.processedAt)} />
                  <BloodBankField
                    label="Expires"
                    value={
                      <span>
                        {formatDateTime(item.expiresAt)}
                        <span className="block text-xs" style={{ color: expiryColor }}>
                          {describeTimeLeft(item.expiresAt, now)}
                        </span>
                      </span>
                    }
                  />
                  <BloodBankField label="Blood bank" value={item.bloodBankName ?? "—"} />
                  <BloodBankField label="Storage location" value={item.storageLocationName ?? "—"} />
                  {item.requestNumber ? (
                    <BloodBankField
                      label={item.holdType ? humanizeStatus(item.holdType) : "Request"}
                      value={item.requestNumber}
                    />
                  ) : null}
                </div>
              </BloodBankDetailSection>
            </Card>

            <BloodBankUnitQrPanel kind="COMPONENT" id={item.id} />

            {traceError ? <BloodBankErrorBanner message={traceError} /> : null}
            {trace ? (
              <BloodBankUnitAuditTimeline data={trace} />
            ) : !canTrace ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                The lifecycle timeline needs QR and traceability access.
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      <BloodBankInventoryActionDialogs
        action={dialog}
        item={item}
        onClose={() => setDialog(null)}
        onDone={(updated) => {
          setDialog(null);
          setItem(updated);
          void load();
        }}
      />
    </>
  );
}
