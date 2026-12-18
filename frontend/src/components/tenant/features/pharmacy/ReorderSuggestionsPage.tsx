"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search, ShoppingCart, TrendingDown } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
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
  type PharmacyOverstockedItem,
  type PharmacyReorderSuggestion,
} from "@/services/pharmacy.service";

/**
 * §3.1's reorder list, which had an engine and no buyer.
 *
 * The suggestion is not "you are below the reorder level" — that is a
 * threshold anybody can eyeball. It is sales velocity against lead time: how
 * many days of cover are left, and how much to buy so the next delivery lands
 * before the shelf empties. The engine computed all of it and nothing read it.
 *
 * Selection is per line and the purchase orders come out grouped by supplier,
 * because that is how they get sent — one buyer does not raise nine orders to
 * the same distributor.
 */

/**
 * The API grades each line, and the grades are the buyer's working order.
 *
 * `critical` is out of stock or inside the lead time — order it or be empty
 * before the delivery lands. `due` is at or below the level. `watch` is
 * neither yet, and is listed so a fast mover climbing towards its level is
 * visible before it gets there.
 */
const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;

const urgencyTone: Record<string, string> = {
  critical: "bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-400",
  due: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  watch: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
};

export function ReorderSuggestionsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canOrder =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [suggestions, setSuggestions] = useState<PharmacyReorderSuggestion[]>(
    [],
  );
  /**
   * Which supplier each line belongs to.
   *
   * A suggestion carries no supplier of its own — the API attaches that only
   * when it groups. So the grouping is always requested and flattened back
   * into a lookup, rather than the screen guessing a supplier per row.
   */
  const [supplierByMedicine, setSupplierByMedicine] = useState<
    Map<string, { id: string | null; name: string }>
  >(new Map());
  /**
   * The other side of the same decision.
   *
   * Somebody choosing what to buy is exactly who needs to be told they already
   * hold three times the ceiling of something else — and it was returned by
   * the API and shown nowhere.
   */
  const [overstocked, setOverstocked] = useState<PharmacyOverstockedItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [coverDays, setCoverDays] = useState("30");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  const loadSuggestions = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await pharmacyService.getReorderSuggestions({
        coverDays: Number(coverDays) || 30,
        groupBySupplier: true,
      });
      setSuggestions(result.suggestions ?? []);
      setOverstocked(result.overstocked ?? []);
      setSupplierByMedicine(
        new Map(
          (result.groups ?? []).flatMap((group) =>
            group.items.map((item) => [
              item.medicineId,
              { id: group.supplierId, name: group.supplierName },
            ]),
          ),
        ),
      );
      // A suggestion list that reloads under a half-made selection would raise
      // orders for items the buyer never ticked.
      setSelected(new Set());
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load reorder suggestions",
      );
    } finally {
      setIsLoading(false);
    }
  }, [coverDays]);

  useEffect(() => {
    void loadSuggestions();
  }, [loadSuggestions]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return suggestions;
    return suggestions.filter(
      (row) =>
        row.medicineName.toLowerCase().includes(term) ||
        (supplierByMedicine.get(row.medicineId)?.name ?? "")
          .toLowerCase()
          .includes(term),
    );
  }, [suggestions, searchQuery, supplierByMedicine]);

  const supplierCount = useMemo(
    () =>
      new Set(
        suggestions
          .filter((row) => selected.has(row.medicineId))
          .map(
            (row) => supplierByMedicine.get(row.medicineId)?.id ?? "none",
          ),
      ).size,
    [suggestions, selected, supplierByMedicine],
  );

  const outOfCover = useMemo(
    () =>
      suggestions.filter(
        (row) => row.daysOfCover !== null && row.daysOfCover <= 7,
      ).length,
    [suggestions],
  );

  const toggle = (medicineId: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(medicineId)) {
        next.delete(medicineId);
      } else {
        next.add(medicineId);
      }
      return next;
    });

  const handleCreateOrders = async () => {
    if (selected.size === 0) {
      toast.error("Tick the items to order first");
      return;
    }

    setIsCreating(true);
    try {
      await pharmacyService.createPurchaseOrdersFromSuggestions({
        medicineIds: [...selected],
        coverDays: Number(coverDays) || 30,
      });
      toast.success(
        `Purchase order${supplierCount === 1 ? "" : "s"} drafted for ${
          supplierCount
        } supplier${supplierCount === 1 ? "" : "s"}`,
      );
      navigateTo("/pharmacy/purchase-orders");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to create purchase orders",
      );
    } finally {
      setIsCreating(false);
    }
  };

  const columns = useMemo<ColumnDef<PharmacyReorderSuggestion>[]>(
    () => [
      {
        id: "select",
        header: "",
        cell: ({ row }) => (
          <input
            type="checkbox"
            className="h-4 w-4"
            checked={selected.has(row.original.medicineId)}
            onChange={() => toggle(row.original.medicineId)}
            aria-label={`Order ${row.original.medicineName}`}
            disabled={!canOrder}
          />
        ),
      },
      {
        accessorKey: "medicineName",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.medicineName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {supplierByMedicine.get(row.original.medicineId)?.name ??
                "no default supplier"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "onHandQty",
        header: "On hand",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.onHandQty}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              reorder at {row.original.reorderLevel}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "daysOfCover",
        header: "Cover",
        cell: ({ row }) => {
          const days = row.original.daysOfCover;
          const tone =
            days === null
              ? undefined
              : days <= 3
                ? "#b91c1c"
                : days <= 7
                  ? "#c2410c"
                  : undefined;
          return (
            <div>
              <p className="text-sm" style={{ color: tone }}>
                {days === null ? "—" : `${days}d`}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {row.original.dailyVelocity.toFixed(1)}/day
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "urgency",
        header: "Urgency",
        cell: ({ row }) => (
          <Badge
            className={urgencyTone[row.original.urgency] ?? urgencyTone.watch}
          >
            {row.original.urgency}
          </Badge>
        ),
      },
      {
        accessorKey: "suggestedQty",
        header: "Suggested",
        cell: ({ row }) => (
          <div className="text-right">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.suggestedQty}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.reason}
            </p>
          </div>
        ),
      },
    ],
    [selected, canOrder, supplierByMedicine],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by item or supplier..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select value={coverDays} onValueChange={setCoverDays}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Cover" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="15">Buy 15 days of cover</SelectItem>
          <SelectItem value="30">Buy 30 days of cover</SelectItem>
          <SelectItem value="45">Buy 45 days of cover</SelectItem>
          <SelectItem value="60">Buy 60 days of cover</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Reorder Suggestions"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Reorder Suggestions" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          canOrder
            ? [
                {
                  label: isCreating
                    ? "Creating..."
                    : `Create PO (${selected.size})`,
                  icon: ShoppingCart,
                  onClick: () => void handleCreateOrders(),
                  variant: "primary",
                  disabled: isCreating || selected.size === 0,
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Suggested items" value={suggestions.length} />
          <StatCard
            label="Under a week of cover"
            value={outOfCover}
            color={outOfCover > 0 ? "#b91c1c" : undefined}
          />
          <StatCard label="Selected" value={selected.size} />
          <StatCard label="Suppliers to order from" value={supplierCount} />
        </div>

        {overstocked.length > 0 ? (
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 overflow-hidden">
            <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50">
              <p className="text-sm text-amber-900 dark:text-amber-300">
                <span style={{ fontWeight: 600 }}>
                  {overstocked.length} item
                  {overstocked.length === 1 ? "" : "s"} above their maximum
                </span>
                {" — "}
                {formatINR(
                  overstocked.reduce((sum, row) => sum + row.excessValue, 0),
                )}{" "}
                tied up in stock beyond the ceiling. Worth reading before
                ordering more of anything.
              </p>
            </div>
            <div className="max-h-56 overflow-y-auto">
              {overstocked.slice(0, 10).map((row) => (
                <div
                  key={row.medicineId}
                  className="flex items-center justify-between gap-3 px-4 py-2 border-b border-amber-100 dark:border-amber-900/40 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-gray-900 dark:text-white truncate">
                      {row.medicineName}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {row.onHandQty} on hand, ceiling {row.maxStockLevel}
                      {" · "}
                      {/* "Never" is a different answer from "a long time", and
                          it is the one that needs a decision. */}
                      {row.excessDaysOfCover === null
                        ? "not selling"
                        : `${row.excessDaysOfCover}d of excess cover`}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm text-amber-900 dark:text-amber-300">
                      {formatINR(row.excessValue)}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      {row.excessQty} over
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Quantities come from sales velocity and lead time, not from the
            reorder level alone &mdash; the level says <em>when</em>, the
            velocity says <em>how much</em>. Selected lines are grouped into one
            purchase order per supplier.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <TrendingDown className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Nothing needs reordering.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Every item has enough cover for the window selected above.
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
