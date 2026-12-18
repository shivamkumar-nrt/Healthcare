"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Repeat, Search } from "lucide-react";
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
  type PharmacyReplacement,
  type ReplacementDirection,
  type ReplacementStatus,
} from "@/services/pharmacy-operations.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  defaultRange,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Replacements (§1 Replacement → Issue / Receive / Modify).
 *
 * Both directions in one register, because they are two halves of one story: a
 * damaged strip handed back by a patient, and the fresh one the distributor
 * sends to cover it. A clinic chasing the second needs to see it against the
 * first, and splitting them by direction would hide exactly the claims nobody
 * has honoured.
 *
 * A replacement posts no accounting entry at all. No money changes hands, so
 * recording it as a credit note plus a fresh sale would reverse revenue that
 * never reversed and add revenue that never happened — wrong in both
 * directions while netting to zero, which is the hardest kind of error to find.
 */

const VIEWS = [
  { id: "all" as const, label: "All" },
  { id: "Issue" as const, label: "Issued to customers" },
  { id: "Receive" as const, label: "Received from distributors" },
];

const STATUS_TONE: Record<ReplacementStatus, string> = {
  Pending:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  Completed:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Cancelled: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export function ReplacementsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canAct =
    !permissionsLoading &&
    (hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue") ||
      hasPermissionSlug(
        permissionSlugs,
        "tenant:pharmacy.inventory:purchase",
      ));

  const [view, setView] = useState<"all" | ReplacementDirection>("all");
  const [statusFilter, setStatusFilter] = useState<ReplacementStatus | "all">(
    "all",
  );
  const [range, setRange] = useState(defaultRange());
  const [rows, setRows] = useState<PharmacyReplacement[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setRows(
        await pharmacyOperationsService.listReplacements({
          direction: view === "all" ? undefined : view,
          status: statusFilter === "all" ? undefined : statusFilter,
          from: range.from,
          to: range.to,
        }),
      );
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load replacements"));
    } finally {
      setIsLoading(false);
    }
  }, [view, statusFilter, range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.medicineName ?? "").toLowerCase().includes(term) ||
        (row.counterpartyName ?? "").toLowerCase().includes(term) ||
        (row.supplierName ?? "").toLowerCase().includes(term) ||
        (row.againstReference ?? "").toLowerCase().includes(term),
    );
  }, [rows, searchQuery]);

  const handleComplete = async (row: PharmacyReplacement) => {
    const batch = window.prompt(
      `Mark ${row.code} done. Which batch was given instead? (Leave blank if the same batch.)`,
      row.replacementBatchNo ?? "",
    );
    if (batch === null) return;

    try {
      await pharmacyOperationsService.completeReplacement(row.id, {
        replacementBatchNo: batch.trim() || undefined,
      });
      toast.success(`${row.code} completed`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to complete the replacement"));
    }
  };

  const handleCancel = async (row: PharmacyReplacement) => {
    const reason = window.prompt(`Cancel ${row.code}? Say why.`, "");
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A reason is required.");
      return;
    }

    try {
      await pharmacyOperationsService.cancelReplacement(row.id, reason.trim());
      toast.success(`${row.code} cancelled`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to cancel the replacement"));
    }
  };

  const columns = useMemo<ColumnDef<PharmacyReplacement>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Replacement",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.code}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.replacementDate} ·{" "}
              {row.original.direction === "Issue"
                ? "to customer"
                : "from distributor"}
            </p>
          </div>
        ),
      },
      {
        id: "item",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.medicineName ?? "—"}
              <span className="text-gray-500 dark:text-zinc-400">
                {" "}
                × {row.original.quantity}
              </span>
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.batchNo ? `batch ${row.original.batchNo}` : "—"}
              {row.original.replacementBatchNo
                ? ` → ${row.original.replacementBatchNo}`
                : ""}
            </p>
          </div>
        ),
      },
      {
        id: "counterparty",
        header: "With",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.supplierName ??
                row.original.counterpartyName ??
                "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.againstReference
                ? `against ${row.original.againstReference}`
                : "no reference"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "reason",
        header: "Reason",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.reason}</Badge>
        ),
      },
      {
        accessorKey: "goodsValue",
        header: "Goods value",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.goodsValue)}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge className={STATUS_TONE[row.original.status]}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canAct && row.original.status === "Pending" ? (
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleComplete(row.original)}
              >
                Mark done
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs text-red-600 dark:text-red-400"
                onClick={() => void handleCancel(row.original)}
              >
                Cancel
              </Button>
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canAct],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by code, item, party or reference..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as ReplacementStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Pending">Pending</SelectItem>
          <SelectItem value="Completed">Completed</SelectItem>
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

  const pending = visible.filter((row) => row.status === "Pending");
  const owedByDistributor = pending
    .filter((row) => row.direction === "Receive")
    .reduce((sum, row) => sum + row.goodsValue, 0);

  return (
    <>
      <PageHeader
        title="Replacements"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/sales-records"),
          },
          { label: "Sales" },
          { label: "Replacements" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
      />

      <div className="p-4 space-y-4">
        <ViewTabs views={VIEWS} active={view} onChange={setView} />

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Replacements" value={visible.length} />
          <StatCard
            label="Still open"
            value={pending.length}
            color={pending.length > 0 ? "#f59e0b" : undefined}
          />
          <StatCard
            label="Awaited from distributors"
            value={formatINR(owedByDistributor)}
            color={owedByDistributor > 0 ? "#f59e0b" : undefined}
          />
          <StatCard
            label="Goods value"
            value={formatINR(
              visible.reduce((sum, row) => sum + row.goodsValue, 0),
            )}
          />
        </div>

        <NoteBlock>
          A replacement moves stock and nothing else — no revenue, no tax, no
          receivable. Goods are valued at purchase price, because a claim
          against a distributor is for what the stock cost: quoting the retail
          figure turns a conversation about ₹480 into one about ₹700 that the
          supplier declines.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Repeat className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No replacements in this period.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
