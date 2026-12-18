"use client";

import { useCallback, useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankQrService,
  type BloodBankQrLabel,
} from "@/services/blood-bank-qr.service";
import {
  BloodBankErrorBanner,
  BloodBankField,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDate } from "./blood-bank.helpers";
import { INVENTORY_PERMISSIONS } from "./inventory.helpers";

interface QrPanelProps {
  kind: "UNIT" | "COMPONENT";
  id: string;
}

export function BloodBankUnitQrPanel({ kind, id }: QrPanelProps) {
  const can = useBloodBankCan();
  const canRead = can(INVENTORY_PERMISSIONS.qrRead);
  const canPrint = can(INVENTORY_PERMISSIONS.qrCreate);
  const [label, setLabel] = useState<BloodBankQrLabel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(canRead);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLabel(
        kind === "UNIT"
          ? await bloodBankQrService.unitLabel(id)
          : await bloodBankQrService.componentLabel(id),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load the QR code");
    } finally {
      setLoading(false);
    }
  }, [kind, id]);

  useEffect(() => {
    if (canRead) void load();
  }, [canRead, load]);

  if (!canRead) return null;

  const print = async () => {
    if (kind === "COMPONENT") {
      bloodBankQrService.openComponentLabelPdf(id);
      return;
    }
    bloodBankQrService.openUnitLabelPdf(id);
    try {
      await bloodBankQrService.markUnitLabelPrinted(id);
      await load();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Could not record the label print");
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          QR label
        </h3>
        {canPrint ? (
          <Button size="sm" variant="outline" onClick={() => void print()}>
            <Printer className="w-3.5 h-3.5 mr-1.5" /> Print label
          </Button>
        ) : null}
      </div>
      {error ? <BloodBankErrorBanner message={error} /> : null}
      {loading ? (
        <Skeleton className="h-44 w-44" />
      ) : label ? (
        <div className="flex flex-col gap-4 sm:flex-row">
          {/* Server-rendered PNG data URL: nothing for next/image to optimise. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={label.qrPngDataUrl}
            alt={`QR code for ${label.componentNumber ?? label.unitNumber}`}
            className="h-44 w-44 rounded-md border border-gray-200 bg-white p-2 dark:border-zinc-800"
          />
          <div className="grid grid-cols-2 gap-3 content-start">
            <BloodBankField label="Unit" value={label.unitNumber} />
            <BloodBankField label="Component" value={label.componentNumber ?? "—"} />
            <BloodBankField label="Blood group" value={label.bloodGroup} />
            <BloodBankField label="Expires" value={formatDate(label.expiresAt)} />
            <BloodBankField label="Labels printed" value={label.labelPrintCount} />
          </div>
        </div>
      ) : null}
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        The QR encodes only an opaque token. Scanning it never changes a status.
      </p>
    </Card>
  );
}
