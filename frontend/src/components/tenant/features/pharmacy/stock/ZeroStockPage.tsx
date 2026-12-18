"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PackageX, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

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
import {
  pharmacyService,
  type PharmacyMedicine,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Zero / out-of-stock list (§4 Stocks).
 *
 * The stock screen is a list of what the pharmacy *has*, and by construction
 * cannot show what it has run out of — an item at zero is the one row a stock
 * report never draws attention to. This is that list, which is the one a buyer
 * actually works from.
 *
 * Two views, because they are different problems: an item at zero is a sale
 * already lost, and an item below its reorder level is one about to be. Both
 * are here so nobody has to remember to check twice.
 */

type View = "zero" | "low";

export function ZeroStockPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [view, setView] = useState<View>("zero");
  const [rows, setRows] = useState<PharmacyMedicine[]>([]);
  const [manufacturers, setManufacturers] = useState<string[]>([]);
  const [manufacturerFilter, setManufacturerFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [page, facets] = await Promise.all([
        pharmacyService.listMedicines({
          status: view === "zero" ? "Out of Stock" : "Low Stock",
          manufacturer:
            manufacturerFilter === "all" ? undefined : manufacturerFilter,
          limit: 100,
        }),
        pharmacyService.listMedicineFacets().catch(() => null),
      ]);
      setRows(page.data);
      if (facets) {
        setManufacturers(facets.manufacturers.map((row) => row.value));
      }
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the stock list"));
    } finally {
      setIsLoading(false);
    }
  }, [view, manufacturerFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.name.toLowerCase().includes(term) ||
        row.code.toLowerCase().includes(term) ||
        (row.manufacturer ?? "").toLowerCase().includes(term),
    );
  }, [rows, searchQuery]);

  const columns = useMemo<ColumnDef<PharmacyMedicine>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.code} · {row.original.manufacturer || "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "stockQty",
        header: "On hand",
        cell: ({ row }) => (
          <div className="text-right">
            <p
              className="text-sm"
              style={{
                fontWeight: 600,
                color: row.original.stockQty <= 0 ? "#dc2626" : "#f59e0b",
              }}
            >
              {row.original.stockQty}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              min {row.original.minStockLevel}
            </p>
          </div>
        ),
      },
      {
        id: "shortfall",
        header: "Shortfall to min",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {Math.max(
              0,
              row.original.minStockLevel - row.original.stockQty,
            ) || "—"}
          </div>
        ),
      },
      {
        id: "value",
        header: "Cost to refill",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {formatINR(
              Math.max(0, row.original.minStockLevel - row.original.stockQty) *
                row.original.purchasePrice,
            )}
          </div>
        ),
      },
      {
        id: "supplier",
        header: "Supplier",
        cell: ({ row }) => (
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            {row.original.supplierName || "—"}
          </p>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => navigateTo(`/pharmacy/medicines/${row.original.id}`)}
            >
              Open
            </Button>
          </div>
        ),
      },
    ],
    [navigateTo],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by item, code or company..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select value={manufacturerFilter} onValueChange={setManufacturerFilter}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Company" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Companies</SelectItem>
          {manufacturers.map((name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const refillCost = visible.reduce(
    (sum, row) =>
      sum +
      Math.max(0, row.minStockLevel - row.stockQty) * row.purchasePrice,
    0,
  );

  return (
    <>
      <PageHeader
        title="Zero Stock"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/stock") },
          { label: "Stock" },
          { label: "Zero Stock" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs"
            onClick={() => navigateTo("/pharmacy/reorder")}
          >
            Reorder suggestions
          </Button>
        }
      />

      <div className="p-4 space-y-4">
        <div className="flex flex-wrap gap-1.5 border-b border-gray-200 dark:border-zinc-800 pb-2">
          {(
            [
              { id: "zero" as const, label: "Out of stock" },
              { id: "low" as const, label: "Below minimum" },
            ]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`px-3 py-1.5 rounded-md text-xs transition-colors ${
                view === tab.id
                  ? "bg-gray-900 text-white dark:bg-white dark:text-zinc-900"
                  : "text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800"
              }`}
              style={{ fontWeight: view === tab.id ? 600 : 500 }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard
            label={view === "zero" ? "Items at zero" : "Items below minimum"}
            value={visible.length}
            color={visible.length > 0 ? "#dc2626" : "#059669"}
          />
          <StatCard
            label="Cost to bring to minimum"
            value={formatINR(refillCost)}
          />
          <StatCard
            label="Companies affected"
            value={
              new Set(visible.map((row) => row.manufacturer).filter(Boolean))
                .size
            }
          />
        </div>

        <NoteBlock>
          {view === "zero"
            ? "An item at zero is a sale already lost. The stock screen lists what the pharmacy has and so can never draw attention to these — which is why they get their own list."
            : "Below the minimum, but not yet out. These are the ones still worth ordering before a patient is turned away."}
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <PackageX className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                {view === "zero"
                  ? "Nothing is out of stock."
                  : "Nothing is below its minimum level."}
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
