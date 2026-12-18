"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PackageX, Search } from "lucide-react";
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
  type PharmacyPurchaseReturn,
  type PharmacyPurchaseReturnStatus,
  type SupplierOption,
} from "@/services/pharmacy.service";

/**
 * §3.1's purchase return, which is a debit note wearing a different name.
 *
 * The backend already raised a GST-compliant note, numbered per financial
 * year, with the tax split out — because a return to a distributor is a tax
 * document, not an inventory note. What was missing was the register: the
 * list an accountant reconciles against the supplier's credit, and the place a
 * pharmacist marks one settled once that credit lands.
 *
 * Creation stays where the stock is — a return is raised from the batch it
 * came from, in Batches & Expiry — so this screen deliberately does not offer
 * a "new return" button that would ask somebody to type a batch from memory.
 */

const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const statusTone: Record<PharmacyPurchaseReturnStatus, string> = {
  Draft: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
  Sent: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  Settled:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Cancelled: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export function PurchaseReturnsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canSettle =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");

  const [returns, setReturns] = useState<PharmacyPurchaseReturn[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    PharmacyPurchaseReturnStatus | "all"
  >("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const loadReturns = useCallback(async () => {
    setIsLoading(true);
    try {
      const [rows, supplierOptions] = await Promise.all([
        pharmacyService.listPurchaseReturns({
          status: statusFilter === "all" ? undefined : statusFilter,
          supplierId: supplierFilter === "all" ? undefined : supplierFilter,
        }),
        pharmacyService.listSupplierOptions().catch(() => []),
      ]);
      setReturns(rows);
      setSuppliers(supplierOptions);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load purchase returns",
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, supplierFilter]);

  useEffect(() => {
    void loadReturns();
  }, [loadReturns]);

  const visibleReturns = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return returns;
    return returns.filter(
      (row) =>
        row.noteNumber.toLowerCase().includes(term) ||
        (row.supplier?.name ?? "").toLowerCase().includes(term) ||
        (row.supplierInvoiceNo ?? "").toLowerCase().includes(term),
    );
  }, [returns, searchQuery]);

  const outstanding = useMemo(
    () =>
      returns
        .filter((row) => row.status === "Sent")
        .reduce((sum, row) => sum + Number(row.totalAmount ?? 0), 0),
    [returns],
  );

  const handleSettle = async (row: PharmacyPurchaseReturn) => {
    const notes = window.prompt(
      `Mark ${row.noteNumber} settled? Add the supplier's credit note reference if you have it.`,
      "",
    );
    if (notes === null) return;

    try {
      await pharmacyService.settlePurchaseReturn(row.id, {
        status: "Settled",
        notes: notes.trim() || undefined,
      });
      toast.success(`${row.noteNumber} settled`);
      await loadReturns();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to settle the return",
      );
    }
  };

  const columns = useMemo<ColumnDef<PharmacyPurchaseReturn>[]>(
    () => [
      {
        accessorKey: "noteNumber",
        header: "Debit note",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.noteNumber}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.noteDate} · {row.original.financialYear}
            </p>
          </div>
        ),
      },
      {
        id: "supplier",
        header: "Supplier",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.supplier?.name ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.supplierInvoiceNo
                ? `against ${row.original.supplierInvoiceNo}`
                : row.original.supplierGstin ?? "—"}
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
        accessorKey: "totalAmount",
        header: "Value",
        cell: ({ row }) => (
          <div className="text-right">
            <p className="text-sm text-gray-900 dark:text-white">
              {formatINR(row.original.totalAmount)}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              taxable {formatINR(row.original.taxableValue)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge className={statusTone[row.original.status]}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canSettle && row.original.status === "Sent" ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleSettle(row.original)}
              >
                Mark settled
              </Button>
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canSettle],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by note number, supplier or invoice..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as PharmacyPurchaseReturnStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Draft">Draft</SelectItem>
          <SelectItem value="Sent">Sent</SelectItem>
          <SelectItem value="Settled">Settled</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
      <Select value={supplierFilter} onValueChange={setSupplierFilter}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Supplier" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Suppliers</SelectItem>
          {suppliers.map((supplier) => (
            <SelectItem key={supplier.id} value={supplier.id}>
              {supplier.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Purchase Returns"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Purchase Returns" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Debit notes" value={returns.length} />
          <StatCard
            label="Awaiting credit"
            value={returns.filter((row) => row.status === "Sent").length}
            color={outstanding > 0 ? "#f59e0b" : undefined}
          />
          <StatCard label="Value outstanding" value={formatINR(outstanding)} />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            A return to a distributor is a GST debit note, numbered per
            financial year with the tax split out. Raise one from the batch
            itself in Batches &amp; Expiry &mdash; this is where you track
            whether the supplier&rsquo;s credit has landed.
          </p>
        </div>

        <DataTable
          columns={columns}
          data={visibleReturns}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <PackageX className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No purchase returns yet.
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
