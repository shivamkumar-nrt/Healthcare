"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Truck, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyUnbilledReceipt,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Purchase challans (§1 Purchase → Challan).
 *
 * A challan is stock that arrived without a bill. That gap is not a paperwork
 * detail — it is a real liability the ledger has not yet recorded, because the
 * goods are on the shelf and being sold while nothing is owed to anybody
 * according to the books.
 *
 * So this screen is deliberately the *unbilled* receipts rather than a new
 * document type. The delivery is already recorded as a GRN; what makes it a
 * challan is that no supplier bill has been matched to it yet, and the useful
 * list is exactly the one that shows how long each has been sitting that way.
 */
export function PurchaseChallanPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canBill =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [receipts, setReceipts] = useState<PharmacyUnbilledReceipt[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const result = await pharmacyService.findUnbilledReceipts();
      setReceipts(result.rows ?? []);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load purchase challans"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return receipts;
    return receipts.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        row.supplierName.toLowerCase().includes(term) ||
        (row.supplierInvoiceNo ?? "").toLowerCase().includes(term),
    );
  }, [receipts, searchQuery]);

  const daysSince = (date: string) => {
    const then = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(then)) return 0;
    return Math.max(
      0,
      Math.round((Date.now() - then) / (24 * 60 * 60 * 1000)),
    );
  };

  const columns = useMemo<ColumnDef<PharmacyUnbilledReceipt>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Challan",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.code}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.receivedOn?.slice(0, 10) ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "supplierName",
        header: "Supplier",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.supplierName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.supplierInvoiceNo
                ? `their ref ${row.original.supplierInvoiceNo}`
                : "no invoice reference"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "source",
        header: "Stage",
        cell: ({ row }) => (
          <Badge variant="outline">
            {row.original.source === "receipt"
              ? "Delivered, unbilled"
              : "Ordered, not received"}
          </Badge>
        ),
      },
      {
        id: "age",
        header: "Waiting",
        cell: ({ row }) => {
          const days = daysSince(row.original.receivedOn ?? "");
          return (
            <div className="text-right">
              <p
                className="text-sm"
                style={{
                  fontWeight: 600,
                  color:
                    days > 30 ? "#dc2626" : days > 14 ? "#f59e0b" : undefined,
                }}
              >
                {days} day{days === 1 ? "" : "s"}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "value",
        header: "Value",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.value)}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: () =>
          canBill ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => navigateTo("/pharmacy/payables")}
              >
                Enter bill
              </Button>
            </div>
          ) : null,
      },
    ],
     
    [canBill, navigateTo],
  );

  const filterPanel = (
    <div className="flex-1">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          placeholder="Search by challan, supplier or invoice reference..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9 h-9 text-sm"
        />
      </div>
    </div>
  );

  const unbilledValue = visible.reduce((sum, row) => sum + row.value, 0);
  const stale = visible.filter(
    (row) => daysSince(row.receivedOn ?? "") > 30,
  ).length;

  return (
    <>
      <PageHeader
        title="Challan"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/goods-receipts"),
          },
          { label: "Purchase" },
          { label: "Challan" },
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
            onClick={() => navigateTo("/pharmacy/goods-receipts")}
          >
            Goods receipts
          </Button>
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Open challans" value={visible.length} />
          <StatCard
            label="Unbilled value"
            value={formatINR(unbilledValue)}
            color={unbilledValue > 0 ? "#f59e0b" : undefined}
          />
          <StatCard
            label="Waiting over 30 days"
            value={stale}
            color={stale > 0 ? "#dc2626" : undefined}
          />
        </div>

        <NoteBlock>
          Every row here is stock the pharmacy holds and is selling, with no
          supplier bill recorded against it — so the goods are on the shelf and
          the books owe nobody for them. Entering the bill closes the gap; until
          then the payables figure understates what the clinic actually owes by
          the value above.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Truck className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                Every delivery has a bill against it.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
