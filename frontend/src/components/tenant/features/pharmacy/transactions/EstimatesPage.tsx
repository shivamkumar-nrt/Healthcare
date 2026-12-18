"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  pharmacyService,
  type PharmacyPosHeldBill,
} from "@/services/pharmacy.service";
import { useAuth } from "@/contexts/AuthContext";

import {
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Estimates (§1 Sale → Direct Invoice / Estimate).
 *
 * A priced basket that is not yet a bill: what a patient was quoted before
 * deciding, and what a counter parked to serve the next person. The till has
 * always been able to hold one, and the only way back to it was standing at
 * the same till — so a quote given yesterday was effectively lost, and an
 * estimate that was never resumed was invisible to everybody.
 *
 * An estimate deliberately reserves no stock and creates no invoice number: it
 * is a promise about price, not about units. Holding stock for somebody is a
 * different document, and it lives in Reservations.
 */
export function EstimatesPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // The counter's held-bill and checkout endpoints need dispensing:issue.
  const canDispense = can("pharmacy.dispensing", "issue");

  const [bills,setBills] = useState<PharmacyPosHeldBill[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setBills(await pharmacyService.listPosHeldBills());
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load estimates"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return bills;
    return bills.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.customerName ?? "").toLowerCase().includes(term) ||
        (row.customerMobile ?? "").toLowerCase().includes(term),
    );
  }, [bills, searchQuery]);

  const columns = useMemo<ColumnDef<PharmacyPosHeldBill>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Estimate",
        cell: ({ row }) => (
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.code}
          </p>
        ),
      },
      {
        id: "customer",
        header: "Customer",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.customerName || "Walk-in"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.customerMobile ||
                (row.original.customerType === "patient"
                  ? (row.original.patientNumber ?? "patient")
                  : "no contact")}
            </p>
          </div>
        ),
      },
      {
        id: "discount",
        header: "Discount",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-600 dark:text-zinc-400">
            {row.original.discountPercent
              ? `${row.original.discountPercent}%`
              : "—"}
          </div>
        ),
      },
      {
        id: "value",
        header: "Quoted",
        cell: ({ row }) => (
          <div
            className="text-right text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {formatINR(row.original.paidAmount + row.original.dueAmount)}
          </div>
        ),
      },
      {
        id: "status",
        header: "Payment",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.paymentStatus}</Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: () =>
          canDispense ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => navigateTo("/pharmacy/pos")}
              >
                Resume at counter
              </Button>
            </div>
          ) : null,
      },
    ],
    [canDispense, navigateTo],
  );

  const filterPanel = (
    <div className="flex-1">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          placeholder="Search by code, customer or mobile..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9 h-9 text-sm"
        />
      </div>
    </div>
  );

  const quoted = visible.reduce(
    (sum, row) => sum + row.paidAmount + row.dueAmount,
    0,
  );

  return (
    <>
      <PageHeader
        title="Estimates"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/sales-records"),
          },
          { label: "Sales" },
          { label: "Estimates" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          canDispense ? (
            <Button
              variant="outline"
              size="sm"
              className="h-9 text-xs"
              onClick={() => navigateTo("/pharmacy/pos")}
            >
              New at counter
            </Button>
          ) : undefined
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard label="Open estimates" value={visible.length} />
          <StatCard label="Value quoted" value={formatINR(quoted)} />
          <StatCard
            label="Named customers"
            value={
              visible.filter((row) => row.customerName || row.patientNumber)
                .length
            }
          />
        </div>

        <NoteBlock>
          An estimate reserves no stock and takes no invoice number — it is a
          promise about price, not about units, so nothing here has been sold
          and nothing is missing from the shelf. To hold the units as well, turn
          it into a reservation.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <FileText className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No estimates are open. Park a basket at the counter to create
                one.
              </p>
            </div>
          }
        />
      </div>
    </>
  );
}
