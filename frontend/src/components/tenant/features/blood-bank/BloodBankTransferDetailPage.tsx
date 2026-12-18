"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader, type ActionButton } from "@/components/tenant/dashboard/components/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bloodBankTransfersService,
  type BloodBankTransferDetail,
} from "@/services/blood-bank-transfers.service";
import {
  BloodBankDetailSection,
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodBankTimeline,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { describeTimeLeft, formatDateTime, humanizeStatus } from "./blood-bank.helpers";
import { useBloodBankNameMap } from "./BloodBankCollectionHooks";
import {
  BloodBankTransferActionDialogs,
  type TransferDialogAction,
} from "./BloodBankTransferActionDialogs";
import { TRANSFER_MENU_ITEMS } from "./BloodBankTransferRowMenu";
import {
  buildTransferTimeline,
  getTransferActions,
  type TransferAction,
} from "./transfer.helpers";

export function BloodBankTransferDetailPage({ transferId }: { transferId: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const bankNames = useBloodBankNameMap();

  const [transfer, setTransfer] = useState<BloodBankTransferDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<TransferDialogAction | null>(null);
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTransfer(await bloodBankTransfersService.get(transferId));
      setNow(new Date());
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Failed to load transfer";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [transferId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const actions = useMemo(
    () => (transfer ? getTransferActions(transfer.status, can).filter((a) => a !== "view") : []),
    [transfer, can],
  );

  const runAction = (action: TransferAction) => {
    if (action === "edit") navigateTo(`/blood-bank/transfers/${transferId}/edit`);
    else if (action !== "view") setDialog(action);
  };

  const headerActions: ActionButton[] = actions.map((action) => ({
    label: TRANSFER_MENU_ITEMS[action].label,
    icon: TRANSFER_MENU_ITEMS[action].icon,
    onClick: () => runAction(action),
    variant: action === "request" || action === "approve" || action === "dispatch" || action === "receive"
      ? ("primary" as const)
      : ("outline" as const),
  }));

  const timeline = transfer ? buildTransferTimeline(transfer) : [];
  const closedReason =
    transfer && (transfer.status === "REJECTED" || transfer.status === "CANCELLED")
      ? transfer.decisionReason
      : null;

  return (
    <>
      <PageHeader
        title={transfer?.transferNumber ?? "Transfer"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Transfers", onClick: () => navigateTo("/blood-bank/transfers") },
          { label: transfer?.transferNumber ?? "Details" },
        ]}
        actions={headerActions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={loading}
        reloadTooltip="Refresh transfer"
      />

      <div className="px-4 pb-6 pt-4">
        {loading && !transfer ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : error && !transfer ? (
          <BloodBankErrorBanner message={error} />
        ) : transfer ? (
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
            <BloodBankDetailSection
              title="Overview"
              description="Where the stock is going and where the transfer stands."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <BloodBankField label="Transfer number" value={transfer.transferNumber} />
                <BloodBankField
                  label="Status"
                  value={<BloodBankStatusBadge status={transfer.status} />}
                />
                <BloodBankField label="Items" value={transfer.items.length} />
                <BloodBankField label="Source" value={bankNames[transfer.sourceBloodBankId] ?? "—"} />
                <BloodBankField
                  label="Destination"
                  value={bankNames[transfer.destinationBloodBankId] ?? "—"}
                />
                <BloodBankField label="Reason" value={transfer.reason ? humanizeStatus(transfer.reason) : "—"} />
                <BloodBankField label="Created" value={formatDateTime(transfer.createdAt)} />
                <BloodBankField label="Approved" value={formatDateTime(transfer.approvedAt)} />
                <BloodBankField label="Dispatched" value={formatDateTime(transfer.dispatchedAt)} />
                <BloodBankField label="Received" value={formatDateTime(transfer.receivedAt)} />
                <BloodBankField label="Remarks" value={transfer.remarks} />
                {closedReason ? (
                  <BloodBankField
                    label={transfer.status === "REJECTED" ? "Rejection reason" : "Decision note"}
                    value={closedReason}
                  />
                ) : null}
              </div>
            </BloodBankDetailSection>

            <BloodBankDetailSection
              title="Components"
              description="The bags in this shipment and where each one stands."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                      <th className="py-2 pr-3" style={{ fontWeight: 600 }}>Component</th>
                      <th className="py-2 pr-3" style={{ fontWeight: 600 }}>Group</th>
                      <th className="py-2 pr-3" style={{ fontWeight: 600 }}>Type</th>
                      <th className="py-2 pr-3" style={{ fontWeight: 600 }}>Expires</th>
                      <th className="py-2 pr-3" style={{ fontWeight: 600 }}>Status</th>
                      <th className="py-2" style={{ fontWeight: 600 }}>Received</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transfer.items.map((item) => (
                      <tr key={item.id} className="border-b border-gray-100 last:border-b-0 dark:border-zinc-900">
                        <td className="py-2 pr-3">
                          <button
                            type="button"
                            onClick={() => navigateTo(`/blood-bank/inventory/${item.componentId}`)}
                            className="text-sm text-gray-900 hover:underline dark:text-white"
                            style={{ fontWeight: 600 }}
                          >
                            {item.componentNumber ?? "—"}
                          </button>
                        </td>
                        <td className="py-2 pr-3">
                          <BloodGroupBadge group={item.bloodGroup} />
                        </td>
                        <td className="py-2 pr-3">{item.componentCode ?? "—"}</td>
                        <td className="py-2 pr-3">
                          <div>{formatDateTime(item.expiresAt)}</div>
                          <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                            {describeTimeLeft(item.expiresAt, now)}
                          </div>
                        </td>
                        <td className="py-2 pr-3">
                          <BloodBankStatusBadge status={item.componentStatus} />
                        </td>
                        <td className="py-2">{formatDateTime(item.receivedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BloodBankDetailSection>

            <BloodBankDetailSection
              title="Timeline"
              description="Built from the dates recorded on the transfer."
            >
              <BloodBankTimeline entries={timeline} formatTime={formatDateTime} />
            </BloodBankDetailSection>
          </div>
        ) : null}
      </div>

      <BloodBankTransferActionDialogs
        action={dialog}
        transfer={transfer}
        bankNames={bankNames}
        onClose={() => setDialog(null)}
        onDone={(updated) => {
          setDialog(null);
          setTransfer(updated);
          void load();
        }}
      />
    </>
  );
}
