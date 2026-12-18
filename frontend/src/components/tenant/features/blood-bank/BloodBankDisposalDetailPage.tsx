"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader, type ActionButton } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  bloodBankDisposalService,
  type BloodBankDisposalDetail,
} from "@/services/blood-bank-disposal.service";
import {
  BloodBankDetailSection,
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodBankTimeline,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import {
  BloodBankDisposalActionDialogs,
  DISPOSAL_MENU_ITEMS,
  type DisposalDialogAction,
} from "./BloodBankDisposalActions";
import {
  buildDisposalTimeline,
  getDisposalActions,
  isDisposalClosed,
  selectTimelineItems,
} from "./disposal.helpers";

export function BloodBankDisposalDetailPage({ disposalId }: { disposalId: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [disposal, setDisposal] = useState<BloodBankDisposalDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<DisposalDialogAction | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [openingFile, setOpeningFile] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDisposal(await bloodBankDisposalService.get(disposalId));
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Failed to load disposal";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [disposalId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const actions = useMemo(
    () =>
      disposal
        ? getDisposalActions(disposal.status, can).filter(
            (action): action is DisposalDialogAction => action !== "view",
          )
        : [],
    [disposal, can],
  );

  const headerActions: ActionButton[] = actions.map((action) => ({
    label: DISPOSAL_MENU_ITEMS[action].label,
    icon: DISPOSAL_MENU_ITEMS[action].icon,
    onClick: () => setDialog(action),
    variant: action === "review" || action === "approve" ? ("primary" as const) : ("outline" as const),
  }));

  const timeline = useMemo(
    () => (disposal ? buildDisposalTimeline(disposal.timeline, disposal.decisionReason) : []),
    [disposal],
  );
  const visibleTimeline = selectTimelineItems(timeline, showHistory);

  const openSupportingFile = async () => {
    if (!disposal?.supportingFileId) return;
    setOpeningFile(true);
    try {
      const url = await bloodBankDisposalService.resolveSupportingFileUrl(disposal.supportingFileId);
      if (url) window.open(url, "_blank", "noopener,noreferrer");
      else toast.error("The supporting document could not be found. It may have been deleted.");
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Failed to open the document");
    } finally {
      setOpeningFile(false);
    }
  };

  return (
    <>
      <PageHeader
        title={disposal?.disposalNumber ?? "Disposal"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Disposal", onClick: () => navigateTo("/blood-bank/disposal") },
          { label: disposal?.disposalNumber ?? "Details" },
        ]}
        actions={headerActions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={loading}
        reloadTooltip="Refresh disposal"
      />

      <div className="px-4 pb-6 pt-4">
        {loading && !disposal ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : error && !disposal ? (
          <BloodBankErrorBanner message={error} />
        ) : disposal ? (
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
            {isDisposalClosed(disposal.status) ? (
              <div className="border-b border-gray-200 bg-gray-50 px-4 py-2 text-xs text-gray-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 md:px-6">
                This disposal is {humanizeStatus(disposal.status).toLowerCase()} and can no longer be changed.
              </div>
            ) : null}

            <BloodBankDetailSection
              title="Item"
              description="What is being disposed of."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <BloodBankField
                  label="Status"
                  value={<BloodBankStatusBadge status={disposal.status} />}
                />
                <BloodBankField
                  label="Component"
                  value={
                    disposal.componentId && disposal.componentNumber ? (
                      <button
                        type="button"
                        onClick={() => navigateTo(`/blood-bank/inventory/${disposal.componentId}`)}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {disposal.componentNumber} <ExternalLink className="h-3 w-3" />
                      </button>
                    ) : (
                      "Whole unit"
                    )
                  }
                />
                <BloodBankField
                  label="Unit"
                  value={
                    disposal.unitNumber ? (
                      <button
                        type="button"
                        onClick={() => navigateTo(`/blood-bank/inventory/units/${disposal.unitId}`)}
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        {disposal.unitNumber} <ExternalLink className="h-3 w-3" />
                      </button>
                    ) : (
                      "—"
                    )
                  }
                />
                <BloodBankField label="Component type" value={disposal.componentCode} />
                <BloodBankField label="Blood group" value={<BloodGroupBadge group={disposal.bloodGroup} />} />
                <BloodBankField label="Blood bank" value={bankNames[disposal.bloodBankId] ?? "—"} />
                <BloodBankField
                  label="Status before request"
                  value={<BloodBankStatusBadge status={disposal.previousStatus} />}
                />
              </div>
            </BloodBankDetailSection>

            <BloodBankDetailSection
              title="Reason"
              description="Why the item is being disposed of."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <BloodBankField label="Reason" value={humanizeStatus(disposal.reasonCode)} />
                <BloodBankField label="Category" value={disposal.category} />
                <BloodBankField label="Remarks" value={disposal.remarks} />
                {disposal.decisionReason ? (
                  <BloodBankField
                    label={disposal.status === "REJECTED" ? "Rejection reason" : "Decision note"}
                    value={disposal.decisionReason}
                  />
                ) : null}
                <BloodBankField
                  label="Supporting document"
                  value={
                    disposal.supportingFileId ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5"
                        disabled={openingFile}
                        onClick={() => void openSupportingFile()}
                      >
                        {openingFile ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        Open document
                      </Button>
                    ) : (
                      <span className="text-gray-500 dark:text-zinc-400" style={{ fontWeight: 400 }}>
                        No supporting document attached
                      </span>
                    )
                  }
                />
              </div>
            </BloodBankDetailSection>

            <BloodBankDetailSection
              title="Timeline"
              description="Requested, reviewed, approved or rejected, then disposed."
            >
              <div className="space-y-4">
                <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                  <Switch
                    checked={showHistory}
                    onCheckedChange={setShowHistory}
                    showStateLabel={false}
                    aria-label="Show the full unit history"
                  />
                  Include the unit&apos;s full history
                </label>
                <BloodBankTimeline entries={visibleTimeline} formatTime={formatDateTime} />
              </div>
            </BloodBankDetailSection>
          </div>
        ) : null}
      </div>

      <BloodBankDisposalActionDialogs
        action={dialog}
        disposal={disposal}
        onClose={() => setDialog(null)}
        onDone={() => {
          setDialog(null);
          void load();
        }}
      />
    </>
  );
}
