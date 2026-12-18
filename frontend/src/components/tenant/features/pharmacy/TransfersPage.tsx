"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, PackageCheck, Search, Truck, Undo2 } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { ApiEndpoints } from "@/config/api";
import {
  pharmacyService,
  type PharmacyInTransitTransfer,
} from "@/services/pharmacy.service";

/**
 * Stock that has left one branch and not reached another (§3.3).
 *
 * A transfer used to be one step: source down, destination up, both in the
 * same instant. That is a tidy fiction — for however long the ride takes, the
 * stock is on a bike and it is on neither shelf. The old model showed the same
 * strip in two places at once and gave the receiving branch nothing to
 * acknowledge, so a short delivery was invisible until somebody reconciled at
 * month end.
 *
 * This screen is the middle of that journey. Three things it insists on:
 *
 *  - **A shortfall needs a reason before it can be received.** The units left
 *    the source; something has to say where they went, and "the numbers do not
 *    add up" three weeks later is the outcome this exists to prevent.
 *  - **More than was dispatched is refused**, by the server. A branch counting
 *    thirty against a dispatch of twenty-five has miscounted or is holding a
 *    different carton, and inventing five units to make the paperwork agree is
 *    worse than either.
 *  - **Calling a transfer back returns the stock to the source**, never to the
 *    destination. A cancelled transfer means the goods never went.
 */

export function TransfersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");

  const [rows, setRows] = useState<PharmacyInTransitTransfer[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [receiveTarget, setReceiveTarget] =
    useState<PharmacyInTransitTransfer | null>(null);
  const [receivedQty, setReceivedQty] = useState("");
  const [discrepancyNote, setDiscrepancyNote] = useState("");

  const [cancelTarget, setCancelTarget] =
    useState<PharmacyInTransitTransfer | null>(null);
  const [cancelReason, setCancelReason] = useState("");

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setRows(await pharmacyService.listInTransitTransfers());
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load transfers in transit",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.medicine?.name ?? "").toLowerCase().includes(term) ||
        (row.batch?.batchNo ?? "").toLowerCase().includes(term) ||
        (row.destinationPharmacy?.name ?? "").toLowerCase().includes(term),
    );
  }, [rows, searchQuery]);

  const unitsOnTheRoad = useMemo(
    () => rows.reduce((sum, row) => sum + Number(row.quantity ?? 0), 0),
    [rows],
  );
  const oldestDays = useMemo(() => {
    const now = Date.now();
    const ages = rows
      .map((row) =>
        row.dispatchedAt
          ? Math.floor((now - new Date(row.dispatchedAt).getTime()) / 86400000)
          : 0,
      )
      .filter((days) => Number.isFinite(days));
    return ages.length ? Math.max(...ages) : 0;
  }, [rows]);

  const openReceive = (row: PharmacyInTransitTransfer) => {
    setReceivedQty(String(row.quantity ?? 0));
    setDiscrepancyNote("");
    setReceiveTarget(row);
  };

  const handleReceive = async () => {
    if (!receiveTarget) return;
    const qty = Number(receivedQty);
    if (!Number.isFinite(qty) || qty < 0) {
      toast.error("Enter how many actually arrived");
      return;
    }
    // Checked here as well as on the server so the operator finds out before
    // they have put the carton away.
    if (qty < Number(receiveTarget.quantity ?? 0) && !discrepancyNote.trim()) {
      toast.error("Say what happened to the units that are short");
      return;
    }

    setBusyId(receiveTarget.id);
    try {
      await pharmacyService.receiveStockTransfer(receiveTarget.id, {
        receivedQty: qty,
        discrepancyNote: discrepancyNote.trim() || undefined,
      });
      toast.success("Transfer received");
      setReceiveTarget(null);
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not receive it",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    if (!cancelReason.trim()) {
      toast.error("Say why the transfer is being called back");
      return;
    }

    setBusyId(cancelTarget.id);
    try {
      await pharmacyService.cancelStockTransfer(
        cancelTarget.id,
        cancelReason.trim(),
      );
      toast.success("Stock returned to the sending branch");
      setCancelTarget(null);
      setCancelReason("");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not call it back",
      );
    } finally {
      setBusyId(null);
    }
  };

  const columns = useMemo<ColumnDef<PharmacyInTransitTransfer>[]>(
    () => [
      {
        id: "item",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.medicine?.name ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code}
              {row.original.batch?.batchNo
                ? ` · batch ${row.original.batch.batchNo}`
                : ""}
            </p>
          </div>
        ),
      },
      {
        id: "route",
        header: "Route",
        cell: ({ row }) => (
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            {row.original.sourcePharmacy?.name ??
              row.original.sourceWarehouse?.name ??
              "Main store"}{" "}
            &rarr; {row.original.destinationPharmacy?.name ?? "Pharmacy"}
          </p>
        ),
      },
      {
        id: "qty",
        header: "On the road",
        cell: ({ row }) => (
          <p className="text-sm text-gray-900 dark:text-white tabular-nums">
            {row.original.quantity}
          </p>
        ),
      },
      {
        id: "since",
        header: "Dispatched",
        cell: ({ row }) => {
          if (!row.original.dispatchedAt) {
            return <span className="text-xs text-gray-400">—</span>;
          }
          const days = Math.floor(
            (Date.now() - new Date(row.original.dispatchedAt).getTime()) /
              86400000,
          );
          return (
            <div>
              <p
                className={`text-sm ${
                  days >= 2
                    ? "text-amber-600 dark:text-amber-400"
                    : "text-gray-900 dark:text-white"
                }`}
              >
                {days === 0 ? "Today" : `${days}d ago`}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {new Date(row.original.dispatchedAt).toLocaleDateString(
                  "en-IN",
                )}
              </p>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const busy = busyId === row.original.id;
          return (
            <div className="flex justify-end gap-1">
              <a
                href={`/api${ApiEndpoints.Pharmacy.TransferChallan(row.original.id)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center h-8 px-2.5 text-xs rounded-md text-gray-600 hover:bg-gray-50 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                <FileText className="w-3.5 h-3.5 mr-1" />
                Challan
              </a>
              {canManage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() => openReceive(row.original)}
                >
                  <PackageCheck className="w-3.5 h-3.5 mr-1" />
                  Receive
                </Button>
              ) : null}
              {canManage ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() => {
                    setCancelReason("");
                    setCancelTarget(row.original);
                  }}
                >
                  <Undo2 className="w-3.5 h-3.5 mr-1" />
                  Call back
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
     
    [canManage, busyId],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by item, batch, code or branch..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
    </div>
  );

  const shortfall = receiveTarget
    ? Number(receiveTarget.quantity ?? 0) - Number(receivedQty || "0")
    : 0;

  return (
    <>
      <PageHeader
        title="In Transit"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "In Transit" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Transfers moving" value={rows.length} />
          <StatCard label="Units on the road" value={unitsOnTheRoad} />
          <StatCard
            label="Oldest"
            value={oldestDays === 0 ? "Today" : `${oldestDays} days`}
            color={oldestDays >= 3 ? "#dc2626" : undefined}
          />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            This stock has left one branch and not arrived at another, so it is
            on neither shelf and neither branch can sell it. The sum here is
            what is physically on the road &mdash; without it, that quantity is
            simply missing from every count and the first person to notice is
            whoever reconciles at month end.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Truck className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing is in transit.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Every transfer raised has been received or called back.
              </p>
            </div>
          }
        />
      </div>

      <Dialog
        open={Boolean(receiveTarget)}
        onOpenChange={(open) => {
          if (!open) setReceiveTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>What actually arrived?</DialogTitle>
            <DialogDescription>
              {receiveTarget?.quantity} unit(s) of{" "}
              {receiveTarget?.medicine?.name ?? "this item"} were dispatched.
              Count the carton before confirming.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label className="mb-2 block text-xs font-medium">
                Received quantity
              </Label>
              <Input
                type="number"
                min={0}
                max={receiveTarget?.quantity ?? 0}
                value={receivedQty}
                onChange={(event) => setReceivedQty(event.target.value)}
              />
            </div>

            {shortfall > 0 ? (
              <div className="space-y-2">
                <div className="px-3 py-2 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40">
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    {shortfall} unit(s) short. They left the sending branch, so
                    the ledger has to say where they went &mdash; the shortfall
                    is posted as a loss against this transfer.
                  </p>
                </div>
                <Input
                  value={discrepancyNote}
                  onChange={(event) => setDiscrepancyNote(event.target.value)}
                  placeholder="Two strips crushed in the carton"
                  maxLength={500}
                />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setReceiveTarget(null)}
                disabled={busyId === receiveTarget?.id}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleReceive()}
                disabled={busyId === receiveTarget?.id}
              >
                {busyId === receiveTarget?.id ? "Receiving..." : "Receive"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Call this transfer back</DialogTitle>
            <DialogDescription>
              The stock returns to the branch it left, not to the destination
              &mdash; a cancelled transfer means the goods never went.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label className="mb-2 block text-xs font-medium">Reason</Label>
              <Input
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
                placeholder="Sent to the wrong branch"
                maxLength={500}
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setCancelTarget(null)}
                disabled={busyId === cancelTarget?.id}
              >
                Keep it moving
              </Button>
              <Button
                onClick={() => void handleCancel()}
                disabled={busyId === cancelTarget?.id}
              >
                {busyId === cancelTarget?.id ? "Returning..." : "Call back"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}
