"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardList, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PendingPrescription,
  type PharmacyStockReservation,
} from "@/services/pharmacy.service";

import {
  NoteBlock,
  StatCard,
  ViewTabs,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Orders and the prescription queue (§1 Sale → Order / Prescription, and
 * Order Processing → Sale Order / Pending Orders).
 *
 * Two lists of the same thing at different stages: a promise the pharmacy has
 * made and not yet fulfilled. A prescription written upstairs is an order the
 * counter has not seen; a reservation is one somebody has already paid a hold
 * on. Both were reachable before — one only from the till, the other from its
 * own tab — and neither answered "what do we owe people today", which is the
 * question this screen exists for.
 */

const VIEWS = [
  { id: "prescriptions" as const, label: "Prescription Queue" },
  { id: "orders" as const, label: "Pending Orders" },
];

type View = (typeof VIEWS)[number]["id"];

const RX_TONE: Record<string, string> = {
  Pending: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  "Partially Dispensed":
    "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  Dispensed:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
};

export function OrdersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // Dispensing at the counter checks out through dispensing:issue.
  const canDispense = can("pharmacy.dispensing", "issue");

  const [view, setView] = useState<View>("prescriptions");
  const [prescriptions, setPrescriptions] = useState<PendingPrescription[]>([]);
  const [reservations, setReservations] = useState<PharmacyStockReservation[]>(
    [],
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rxPage, holds] = await Promise.all([
        pharmacyService.listPendingPrescriptions({ limit: 100 }),
        pharmacyService.listStockReservations({}).catch(() => []),
      ]);
      setPrescriptions(rxPage.data);
      setReservations(holds);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the order queue"));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visiblePrescriptions = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return prescriptions;
    return prescriptions.filter(
      (row) =>
        row.patientName.toLowerCase().includes(term) ||
        row.patientNumber.toLowerCase().includes(term) ||
        row.doctorName.toLowerCase().includes(term),
    );
  }, [prescriptions, searchQuery]);

  const visibleReservations = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return reservations;
    return reservations.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.customerName ?? "").toLowerCase().includes(term) ||
        (row.customerMobile ?? "").toLowerCase().includes(term),
    );
  }, [reservations, searchQuery]);

  const rxColumns = useMemo<ColumnDef<PendingPrescription>[]>(
    () => [
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.patientName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.patientNumber} · {row.original.date}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "doctorName",
        header: "Prescriber",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.doctorName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.department}
            </p>
          </div>
        ),
      },
      {
        id: "items",
        header: "Awaiting",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.totalPendingQty} unit
              {row.original.totalPendingQty === 1 ? "" : "s"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.items.length} line
              {row.original.items.length === 1 ? "" : "s"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div>
            <Badge className={RX_TONE[row.original.status] ?? ""}>
              {row.original.status}
            </Badge>
            {row.original.reorderRequestId ? (
              <p className="mt-1 text-xs text-blue-600 dark:text-blue-400">
                patient re-ordered
              </p>
            ) : null}
          </div>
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
                Dispense at counter
              </Button>
            </div>
          ) : null,
      },
    ],
    [canDispense, navigateTo],
  );

  const orderColumns = useMemo<ColumnDef<PharmacyStockReservation>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Order",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.code}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              expires {row.original.expiresAt?.slice(0, 10) ?? "—"}
            </p>
          </div>
        ),
      },
      {
        id: "customer",
        header: "Customer",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.customerName ?? "Walk-in"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.customerMobile ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: "Value",
        cell: ({ row }) => (
          <div className="text-right text-sm text-gray-900 dark:text-white">
            {formatINR(row.original.totalAmount)}
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <div>
            <Badge variant="outline">{row.original.status}</Badge>
            <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
              {row.original.paymentStatus}
            </p>
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: () => (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => navigateTo("/pharmacy/reservations")}
            >
              Open hold
            </Button>
          </div>
        ),
      },
    ],
    [navigateTo],
  );

  const filterPanel = (
    <div className="flex-1">
      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <Input
          placeholder="Search by patient, order code or mobile..."
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          className="pl-9 h-9 text-sm"
        />
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Orders & Rx Queue"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/sales-records"),
          },
          { label: "Sales" },
          { label: "Orders & Rx Queue" },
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
          <StatCard label="Prescriptions waiting" value={prescriptions.length} />
          <StatCard
            label="Units to dispense"
            value={prescriptions.reduce(
              (sum, row) => sum + row.totalPendingQty,
              0,
            )}
          />
          <StatCard label="Orders on hold" value={reservations.length} />
          <StatCard
            label="Value on hold"
            value={formatINR(
              reservations.reduce((sum, row) => sum + row.totalAmount, 0),
            )}
          />
        </div>

        <NoteBlock>
          {view === "prescriptions"
            ? "Prescriptions written upstairs that the counter has not fulfilled. Dispensing happens at the till, which is where the stock and the batch decisions are — this is the list of what is owed."
            : "Stock already set aside for somebody who is not at the counter yet. A hold takes the units out of available stock, so an expired hold that nobody released is stock the shop thinks it does not have."}
        </NoteBlock>

        {view === "prescriptions" ? (
          <DataTable
            columns={rxColumns}
            data={visiblePrescriptions}
            loading={isLoading}
            emptyState={
              <div className="py-10 text-center">
                <ClipboardList className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  Nothing is waiting to be dispensed.
                </p>
              </div>
            }
          />
        ) : (
          <DataTable
            columns={orderColumns}
            data={visibleReservations}
            loading={isLoading}
            emptyState={
              <div className="py-10 text-center">
                <ClipboardList className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  No orders are on hold.
                </p>
              </div>
            }
          />
        )}
      </div>
    </>
  );
}
