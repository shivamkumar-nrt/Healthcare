"use client";

import { useMemo } from "react";
import { Printer } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { bloodBankQrService, type BloodBankScanResult } from "@/services/blood-bank-qr.service";
import {
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
} from "./blood-bank-ui";
import {
  BloodBankUnitAuditTimeline,
  BloodBankUnitTraceability,
} from "./BloodBankUnitTraceability";
import {
  describeTimeLeft,
  formatDateTime,
  formatVolume,
  TONE_STYLES,
} from "./blood-bank.helpers";
import { expiryToneFor } from "./inventory.helpers";
import { scanActionTarget } from "./scan.helpers";

export function BloodBankScanResultView({
  result,
  nearExpiryHours,
}: {
  result: BloodBankScanResult;
  nearExpiryHours: number | null;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const now = useMemo(() => new Date(), []);
  const { traceability: trace } = result;
  const component = result.componentId
    ? trace.components.find((entry) => entry.id === result.componentId)
    : undefined;
  const expiresAt = component?.expiresAt ?? null;
  const expiryColor = TONE_STYLES[expiryToneFor(expiresAt, nearExpiryHours, now)].color;

  const context = {
    kind: result.kind,
    unitId: result.unitId,
    componentId: result.componentId,
  };
  const targets = result.allowedActions.map((action) => ({
    action,
    target: scanActionTarget(action, context),
  }));

  const run = (target: ReturnType<typeof scanActionTarget>) => {
    if (target.type === "label-pdf") {
      if (result.kind === "COMPONENT" && result.componentId) {
        bloodBankQrService.openComponentLabelPdf(result.componentId);
      } else {
        bloodBankQrService.openUnitLabelPdf(result.unitId);
      }
      return;
    }
    if (target.path) navigateTo(target.path);
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs uppercase tracking-wider text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            {result.kind === "COMPONENT" ? "Component" : "Blood unit"}
          </span>
          <BloodBankStatusBadge status={result.status} />
          <BloodGroupBadge group={trace.unit.bloodGroup} />
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <BloodBankField
            label={result.kind === "COMPONENT" ? "Component number" : "Unit number"}
            value={result.componentNumber ?? trace.unit.unitNumber}
          />
          {result.kind === "COMPONENT" ? (
            <BloodBankField label="Unit number" value={trace.unit.unitNumber} />
          ) : null}
          <BloodBankField label="Component" value={component?.componentCode ?? "—"} />
          <BloodBankField label="Volume" value={formatVolume(component ? component.volumeMl : trace.unit.volumeMl)} />
          <BloodBankField
            label="Expires"
            value={
              expiresAt ? (
                <span>
                  {formatDateTime(expiresAt)}
                  <span className="block text-xs" style={{ color: expiryColor }}>
                    {describeTimeLeft(expiresAt, now)}
                  </span>
                </span>
              ) : (
                "—"
              )
            }
          />
          <BloodBankField label="Blood bank" value={trace.unit.bloodBank?.name ?? "—"} />
          <BloodBankField label="Location" value={component?.storageLocationName ?? "—"} />
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            {targets.map(({ action, target }) => (
              <Button key={action} size="sm" variant="outline" onClick={() => run(target)}>
                {target.type === "label-pdf" ? <Printer className="w-3.5 h-3.5 mr-1.5" /> : null}
                {target.label}
              </Button>
            ))}
          </div>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {result.readOnly ? "History only for this item. " : ""}
            Scanning never changes a status; each button opens the screen where the action is
            confirmed.
          </p>
        </div>
      </Card>

      <BloodBankUnitTraceability data={trace} />
      <BloodBankUnitAuditTimeline data={trace} />
    </div>
  );
}
