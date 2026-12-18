"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankCollectionsService,
  type BloodBankQrLabel,
} from "@/services/blood-bank-collections.service";
import { BloodBankErrorBanner, BloodGroupBadge, useBloodBankCan } from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";

/** Unit QR + label data, with Print label (opens the PDF, then records the print). */
export function BloodBankCollectionLabel({ unitId }: { unitId: string }) {
  const can = useBloodBankCan();
  const [label, setLabel] = useState<BloodBankQrLabel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      setLabel(await bloodBankCollectionsService.getUnitLabel(unitId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load label");
    }
  }, [unitId]);

  useEffect(() => {
    if (can("tenant:blood_bank.qr:read")) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- permissions load once; reload on unit change only
  }, [unitId, load]);

  const print = async () => {
    setPrinting(true);
    try {
      bloodBankCollectionsService.openLabelPdf(unitId);
      const printed = await bloodBankCollectionsService.markLabelPrinted(unitId);
      setLabel((current) =>
        current ? { ...current, labelPrintCount: printed.labelPrintCount } : current,
      );
      toast.success("Label print recorded");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record label print");
    } finally {
      setPrinting(false);
    }
  };

  if (!can("tenant:blood_bank.qr:read")) return null;
  if (error) return <BloodBankErrorBanner message={error} />;
  if (!label) return <Skeleton className="h-40 w-full" />;

  return (
    <div className="flex flex-col sm:flex-row gap-4 items-start rounded-lg border border-gray-200 dark:border-zinc-800 p-4">
      {/* data-URL PNG from the API; next/image adds nothing for it */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={label.qrPngDataUrl}
        alt={`QR code for unit ${label.unitNumber}`}
        className="h-36 w-36 rounded bg-white p-1 border border-gray-200"
      />
      <div className="space-y-2 text-sm">
        <div className="text-lg" style={{ fontWeight: 700 }}>
          {label.unitNumber}
        </div>
        <div className="flex items-center gap-2">
          <BloodGroupBadge group={label.bloodGroup} />
          <span className="text-xs text-gray-600 dark:text-zinc-400">
            {label.bloodBankName}
          </span>
        </div>
        <div className="text-xs text-gray-600 dark:text-zinc-400">
          Collected {formatDateTime(label.collectedAt)} · printed{" "}
          {label.labelPrintCount} time{label.labelPrintCount === 1 ? "" : "s"}
        </div>
        {can("tenant:blood_bank.qr:create") ? (
          <Button
            type="button"
            size="sm"
            className="gap-1.5"
            disabled={printing}
            onClick={() => void print()}
          >
            {printing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Printer className="h-3.5 w-3.5" />
            )}
            {label.labelPrintCount > 0 ? "Reprint label" : "Print label"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
