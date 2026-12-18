"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Bike, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyOperationsService,
  type DeliveryStatus,
  type PharmacyDelivery,
  type PharmacyDeliveryLog,
} from "@/services/pharmacy-operations.service";

import {
  NoteBlock,
  StatCard,
  defaultRange,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * The home delivery log (§5 Daily Working → Dispatch Management).
 *
 * A sale is complete the moment it is billed, and everything after that was
 * previously invisible. A pharmacy running home delivery had no way to answer
 * "what is still out with a rider" — the question that matters at closing time,
 * and the one that surfaces a parcel nobody delivered.
 *
 * The cash figure is the part that changes a day-end. A cash-on-delivery bill
 * is counted as collected the moment it is raised, but the money is in a
 * rider's pocket until they come back — so the drawer will not balance, and
 * without this number nobody can say why.
 */

const STATUS_TONE: Record<DeliveryStatus, string> = {
  Pending: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
  Dispatched:
    "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  Delivered:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Failed: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
  Cancelled: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export function DispatchPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canDispatch =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue");

  const [log, setLog] = useState<PharmacyDeliveryLog | null>(null);
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | "all">(
    "all",
  );
  const [range, setRange] = useState(defaultRange());
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setLog(
        await pharmacyOperationsService.listDeliveries({
          status: statusFilter === "all" ? undefined : statusFilter,
          from: range.from,
          to: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the delivery log"));
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const rows = log?.rows ?? [];
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        row.recipientName.toLowerCase().includes(term) ||
        (row.recipientPhone ?? "").toLowerCase().includes(term) ||
        row.address.toLowerCase().includes(term) ||
        (row.trackingRef ?? "").toLowerCase().includes(term),
    );
  }, [log, searchQuery]);

  const advance = async (
    row: PharmacyDelivery,
    status: "Dispatched" | "Delivered" | "Failed",
  ) => {
    try {
      if (status === "Failed") {
        const reason = window.prompt(
          `Why did ${row.code} not arrive? The pattern in these reasons is what says whether the problem is addresses, timing or a rider.`,
          "",
        );
        if (reason === null) return;
        if (!reason.trim()) {
          toast.error("A reason is required to mark a delivery failed.");
          return;
        }
        await pharmacyOperationsService.updateDeliveryStatus(row.id, {
          status,
          failureReason: reason.trim(),
        });
      } else if (status === "Dispatched") {
        const rider = window.prompt(
          "Who is taking it? (Rider name or courier.)",
          row.assignedTo ?? "",
        );
        if (rider === null) return;
        await pharmacyOperationsService.updateDeliveryStatus(row.id, {
          status,
          assignedTo: rider.trim() || undefined,
        });
      } else {
        await pharmacyOperationsService.updateDeliveryStatus(row.id, {
          status,
          codCollected: row.codAmount > 0 ? true : undefined,
        });
      }

      toast.success(`${row.code} marked ${status.toLowerCase()}`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update the delivery"));
    }
  };

  const columns = useMemo<ColumnDef<PharmacyDelivery>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Delivery",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.code}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.scheduledFor ?? "unscheduled"}
              {row.original.scheduledSlot
                ? ` · ${row.original.scheduledSlot}`
                : ""}
            </p>
          </div>
        ),
      },
      {
        id: "recipient",
        header: "Recipient",
        cell: ({ row }) => (
          <div className="max-w-xs">
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.recipientName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 truncate">
              {row.original.recipientPhone
                ? `${row.original.recipientPhone} · `
                : ""}
              {row.original.address}
            </p>
          </div>
        ),
      },
      {
        id: "assigned",
        header: "With",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.assignedTo ?? row.original.courier ?? "—"}
            </p>
            {row.original.trackingRef ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.trackingRef}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "cod",
        header: "Cash to collect",
        cell: ({ row }) =>
          row.original.codAmount > 0 ? (
            <div className="text-right">
              <p
                className="text-sm"
                style={{
                  fontWeight: 600,
                  color: row.original.codCollected ? undefined : "#f59e0b",
                }}
              >
                {formatINR(row.original.codAmount)}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.codCollected ? "collected" : "with the rider"}
              </p>
            </div>
          ) : (
            <div className="text-right text-sm text-gray-400 dark:text-zinc-600">
              prepaid
            </div>
          ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div>
            <Badge className={STATUS_TONE[row.original.status]}>
              {row.original.status}
            </Badge>
            {row.original.failureReason ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400 max-w-[180px]">
                {row.original.failureReason}
              </p>
            ) : null}
            {row.original.attemptCount > 1 ? (
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                attempt {row.original.attemptCount}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          if (!canDispatch) return null;
          const { status } = row.original;
          if (status === "Delivered" || status === "Cancelled") return null;

          return (
            <div className="flex justify-end gap-2">
              {status === "Pending" || status === "Failed" ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => void advance(row.original, "Dispatched")}
                >
                  Dispatch
                </Button>
              ) : null}
              {status === "Dispatched" ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => void advance(row.original, "Delivered")}
                  >
                    Delivered
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs text-red-600 dark:text-red-400"
                    onClick={() => void advance(row.original, "Failed")}
                  >
                    Failed
                  </Button>
                </>
              ) : null}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canDispatch],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by code, recipient, phone or address..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as DeliveryStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Pending">Pending</SelectItem>
          <SelectItem value="Dispatched">Dispatched</SelectItem>
          <SelectItem value="Delivered">Delivered</SelectItem>
          <SelectItem value="Failed">Failed</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
      <Input
        type="date"
        value={range.from}
        onChange={(event) =>
          setRange((current) => ({ ...current, from: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
      <Input
        type="date"
        value={range.to}
        onChange={(event) =>
          setRange((current) => ({ ...current, to: event.target.value }))
        }
        className="h-9 w-full md:w-[150px] text-sm"
      />
    </div>
  );

  return (
    <>
      <PageHeader
        title="Dispatch & Delivery"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/sales-records"),
          },
          { label: "Sales" },
          { label: "Dispatch & Delivery" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <StatCard label="Waiting to go" value={log?.counts.pending ?? 0} />
          <StatCard
            label="Out with a rider"
            value={log?.counts.dispatched ?? 0}
            color={(log?.counts.dispatched ?? 0) > 0 ? "#2563eb" : undefined}
          />
          <StatCard label="Delivered" value={log?.counts.delivered ?? 0} />
          <StatCard
            label="Failed"
            value={log?.counts.failed ?? 0}
            color={(log?.counts.failed ?? 0) > 0 ? "#dc2626" : undefined}
          />
          <StatCard
            label="Cash with riders"
            value={formatINR(log?.outstandingCod ?? 0)}
            color={(log?.outstandingCod ?? 0) > 0 ? "#f59e0b" : undefined}
          />
        </div>

        <NoteBlock>
          {(log?.outstandingCod ?? 0) > 0 ? (
            <>
              {formatINR(log?.outstandingCod ?? 0)} of cash-on-delivery money is
              still with riders. Those bills were counted as collected when they
              were raised, so the drawer will be short by exactly that amount
              until the riders come back — this is the figure that explains it.
            </>
          ) : (
            "No cash is out with a rider. Every collected bill is accounted for in the drawer."
          )}
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Bike className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No deliveries booked in this period. Book one against a bill in
                Sales Records.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
