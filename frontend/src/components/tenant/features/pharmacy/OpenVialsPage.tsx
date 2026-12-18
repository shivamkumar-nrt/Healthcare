"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, Syringe, Trash2 } from "lucide-react";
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
  pharmacyService,
  type PharmacyOpenVial,
} from "@/services/pharmacy.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

/**
 * §5.5's open-vial register, which had no screen.
 *
 * Botulinum, fillers and multi-dose vials are the clinic's core spend, and the
 * rule that governs them is not the printed batch expiry: once a vial is
 * pierced it has a *beyond-use date* of its own, usually far sooner. The
 * backend enforced that and consumed open vials first; nobody could see it.
 *
 * The list leads with what is closest to being wasted, because that is the
 * only reason to open this screen mid-shift.
 */

const CLOSE_REASONS = [
  "Fully used",
  "Beyond use date",
  "Contaminated",
  "Damaged",
  "Other",
] as const;

const daysBetween = (fromIso: string, toIso: string) =>
  Math.round(
    (new Date(`${toIso.slice(0, 10)}T00:00:00`).getTime() -
      new Date(`${fromIso.slice(0, 10)}T00:00:00`).getTime()) /
      86_400_000,
  );

export function OpenVialsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canDiscard =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:expiry");

  const [vials, setVials] = useState<PharmacyOpenVial[]>([]);
  const [includeClosed, setIncludeClosed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSweeping, setIsSweeping] = useState(false);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const loadVials = useCallback(async () => {
    setIsLoading(true);
    try {
      setVials(await pharmacyService.listOpenVials({ includeClosed }));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load open vials",
      );
    } finally {
      setIsLoading(false);
    }
  }, [includeClosed]);

  useEffect(() => {
    void loadVials();
  }, [loadVials]);

  const visibleVials = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    const rows = term
      ? vials.filter(
          (vial) =>
            (vial.medicine?.name ?? "").toLowerCase().includes(term) ||
            (vial.batch?.batchNo ?? "").toLowerCase().includes(term) ||
            vial.code.toLowerCase().includes(term),
        )
      : vials;

    // Soonest beyond-use date first: an open vial is a clock, and the one
    // about to run out is the only one worth interrupting a shift for.
    return [...rows].sort((a, b) => {
      if (a.isClosed !== b.isClosed) return a.isClosed ? 1 : -1;
      return a.beyondUseDate.localeCompare(b.beyondUseDate);
    });
  }, [vials, searchQuery]);

  const openCount = useMemo(
    () => vials.filter((vial) => !vial.isClosed).length,
    [vials],
  );
  const expiringCount = useMemo(
    () =>
      vials.filter(
        (vial) => !vial.isClosed && daysBetween(today, vial.beyondUseDate) <= 1,
      ).length,
    [vials, today],
  );
  const wastedUnits = useMemo(
    () => vials.reduce((sum, vial) => sum + Number(vial.wastedUnits ?? 0), 0),
    [vials],
  );

  const handleDiscard = async (vial: PharmacyOpenVial) => {
    const reason = window.prompt(
      `Why is ${vial.medicine?.name ?? "this vial"} (${
        vial.remainingUnits
      } units left) being discarded? The reason appears in the wastage report.`,
      "Beyond use date",
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast.error("A discard needs a reason");
      return;
    }

    try {
      await pharmacyService.discardVial(vial.id, { reason: reason.trim() });
      toast.success(`${vial.code} discarded — wastage logged`);
      await loadVials();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to discard the vial",
      );
    }
  };

  const handleSweep = async () => {
    const confirmed = await confirmAction({
      title: "Close every vial past its beyond-use date?",
      description: "Each one is discarded and its remaining units go to the wastage report. This cannot be undone.",
      confirmLabel: "Close vials",
    });
    if (!confirmed) return;
    setIsSweeping(true);
    try {
      const result = await pharmacyService.sweepExpiredVials();
      toast.success(
        result.discarded === 0
          ? "No vials are past their beyond-use date"
          : `${result.discarded} vial(s) past their beyond-use date closed`,
      );
      await loadVials();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to sweep expired vials",
      );
    } finally {
      setIsSweeping(false);
    }
  };

  const columns = useMemo<ColumnDef<PharmacyOpenVial>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Vial",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.medicine?.name ?? "Unknown item"}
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
        accessorKey: "remainingUnits",
        header: "Units left",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.remainingUnits} / {row.original.totalUnits}
          </span>
        ),
      },
      {
        accessorKey: "openedAt",
        header: "Opened",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-300">
            {new Date(row.original.openedAt).toLocaleString("en-IN", {
              day: "2-digit",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        ),
      },
      {
        accessorKey: "beyondUseDate",
        header: "Beyond use",
        cell: ({ row }) => {
          const days = daysBetween(today, row.original.beyondUseDate);
          const tone =
            days < 0
              ? "#b91c1c"
              : days <= 1
                ? "#c2410c"
                : undefined;
          return (
            <div>
              <p className="text-sm" style={{ color: tone }}>
                {row.original.beyondUseDate}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.isClosed
                  ? "closed"
                  : days < 0
                    ? `${Math.abs(days)}d overdue`
                    : days === 0
                      ? "today"
                      : `${days}d left`}
              </p>
            </div>
          );
        },
      },
      {
        id: "state",
        header: "Status",
        cell: ({ row }) =>
          row.original.isClosed ? (
            <Badge variant="outline">
              {row.original.closeReason ?? "Closed"}
            </Badge>
          ) : (
            <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
              Open
            </Badge>
          ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          row.original.isClosed || !canDiscard ? null : (
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleDiscard(row.original)}
              >
                <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                Discard
              </Button>
            </div>
          ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [today, canDiscard],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by item, batch or vial reference..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={includeClosed ? "all" : "open"}
        onValueChange={(value) => setIncludeClosed(value === "all")}
      >
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Show" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="open">Open vials only</SelectItem>
          <SelectItem value="all">Include closed</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Open Vials"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Open Vials" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          canDiscard
            ? [
                {
                  label: isSweeping ? "Sweeping..." : "Close Expired",
                  icon: Trash2,
                  onClick: () => void handleSweep(),
                  variant: "outline",
                  disabled: isSweeping,
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Open vials" value={openCount} />
          <StatCard
            label="Due today or overdue"
            value={expiringCount}
            color={expiringCount > 0 ? "#c2410c" : undefined}
          />
          <StatCard label="Units wasted" value={wastedUnits} />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            A pierced vial has its own beyond-use date, which is usually far
            earlier than the expiry printed on the batch. Dispensing draws from
            open vials first, so the balance here is consumed before any sealed
            stock is touched.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={visibleVials}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Syringe className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No open vials.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                A vial appears here the moment it is pierced during dispensing.
              </p>
            </div>
          }
        />
      </div>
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

export { CLOSE_REASONS };
