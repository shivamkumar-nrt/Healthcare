"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PackageCheck, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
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
  type PharmacyGoodsReceipt,
  type PharmacyGoodsReceiptDetail,
  type PharmacyGoodsReceiptRegister,
  type SupplierOption,
} from "@/services/pharmacy.service";

/**
 * §3.2's GRN register — deliveries as documents.
 *
 * The backend has recorded goods receipts for a while and nothing read them.
 * Payables answers what is *owed*; this answers what *arrived*, and the two are
 * different questions that both have to be open when a distributor's monthly
 * statement is reconciled. A delivery that never became a bill shows only here.
 *
 * Charged and free quantities are kept apart everywhere on this screen. A
 * distributor's free issue is not a discount — it arrives as stock, it expires
 * like stock, and it must never be paid for — so a single "quantity" column
 * would either overstate the bill or lose the units, and both are wrong in a
 * way somebody only finds at stock take.
 *
 * There is no "new GRN" button. A delivery is recorded against the order it
 * settles, on the purchase order, or imported from the distributor's own file;
 * offering a blank form here would invite somebody to key a delivery that no
 * order and no invoice backs.
 */

const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value: string | null) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

export function GoodsReceiptsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const [register, setRegister] = useState<PharmacyGoodsReceiptRegister | null>(
    null,
  );
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [openReceipt, setOpenReceipt] =
    useState<PharmacyGoodsReceiptDetail | null>(null);
  const [isDetailLoading, setIsDetailLoading] = useState(false);

  const loadRegister = useCallback(async () => {
    setIsLoading(true);
    try {
      const [data, supplierOptions] = await Promise.all([
        pharmacyService.listGoodsReceipts({
          supplierId: supplierFilter === "all" ? undefined : supplierFilter,
        }),
        pharmacyService.listSupplierOptions().catch(() => []),
      ]);
      setRegister(data);
      setSuppliers(supplierOptions);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the GRN register",
      );
    } finally {
      setIsLoading(false);
    }
  }, [supplierFilter]);

  useEffect(() => {
    void loadRegister();
  }, [loadRegister]);

  const rows = useMemo(() => register?.rows ?? [], [register]);

  // Searched here rather than on the server: the register is capped at a few
  // hundred rows and a round trip per keystroke would be slower than the filter.
  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        row.code.toLowerCase().includes(term) ||
        (row.supplierName ?? "").toLowerCase().includes(term) ||
        (row.supplierInvoiceNo ?? "").toLowerCase().includes(term) ||
        (row.purchaseOrderCode ?? "").toLowerCase().includes(term),
    );
  }, [rows, searchQuery]);

  /**
   * Deliveries with no distributor bill number against them.
   *
   * Surfaced as its own figure because this is the row that will never match a
   * supplier statement. It is a data-entry gap, not an accounting one, and it
   * is only cheap to fix while somebody still remembers the delivery.
   */
  const unbilled = useMemo(
    () => rows.filter((row) => !row.supplierInvoiceNo?.trim()).length,
    [rows],
  );

  const handleOpen = async (row: PharmacyGoodsReceipt) => {
    setIsDetailLoading(true);
    // The row is shown immediately and the lines fill in, so opening a delivery
    // never presents an empty dialog while the request is in flight.
    setOpenReceipt(row);
    try {
      setOpenReceipt(await pharmacyService.getGoodsReceipt(row.id));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load the delivery",
      );
    } finally {
      setIsDetailLoading(false);
    }
  };

  const columns = useMemo<ColumnDef<PharmacyGoodsReceipt>[]>(
    () => [
      {
        accessorKey: "code",
        header: "GRN",
        cell: ({ row }) => (
          <div>
            <button
              onClick={() => void handleOpen(row.original)}
              className="text-sm font-medium text-gray-900 dark:text-white hover:underline cursor-pointer"
              style={{ color: "var(--brand-primary)" }}
            >
              {row.original.code}
            </button>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {formatDate(row.original.receiptDate)}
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
              {row.original.supplierName ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.purchaseOrderCode
                ? `against ${row.original.purchaseOrderCode}`
                : "no purchase order"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "supplierInvoiceNo",
        header: "Supplier bill",
        cell: ({ row }) =>
          row.original.supplierInvoiceNo?.trim() ? (
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.supplierInvoiceNo}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {formatDate(row.original.supplierInvoiceDate)}
              </p>
            </div>
          ) : (
            // Named rather than left blank: this is the delivery that will
            // never reconcile against the distributor's statement.
            <Badge className="bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">
              no bill number
            </Badge>
          ),
      },
      {
        accessorKey: "chargedQty",
        header: "Quantity",
        cell: ({ row }) => (
          <div className="text-right">
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.chargedQty}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.freeQty > 0
                ? `+${row.original.freeQty} free`
                : `${row.original.lineCount} line${
                    row.original.lineCount === 1 ? "" : "s"
                  }`}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "totalValue",
        header: "Value",
        cell: ({ row }) => (
          <div className="text-right">
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {formatINR(row.original.totalValue)}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.receivedByName ?? "receiver not recorded"}
            </p>
          </div>
        ),
      },
    ],
    [],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by GRN, supplier, bill number or order..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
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
        title="GRN Register"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/purchase-orders"),
          },
          { label: "GRN Register" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Deliveries" value={register?.totalCount ?? 0} />
          <StatCard
            label="Value received"
            value={formatINR(register?.totals.totalValue ?? 0)}
          />
          <StatCard label="Free units" value={register?.totals.freeQty ?? 0} />
          <StatCard
            label="Missing bill number"
            value={unbilled}
            color={unbilled > 0 ? "#b45309" : undefined}
          />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Payables says what is <em>owed</em>; this says what <em>arrived</em>.
            A delivery that never became a bill shows only here, which is why
            both are open when a distributor&rsquo;s statement is reconciled.
            Free units are counted separately from charged ones &mdash; they are
            stock that expires, not a discount.
          </p>
          {register?.registerBeginsOn ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1.5">
              Register begins {formatDate(register.registerBeginsOn)}. Earlier
              receipts moved stock and updated their order lines but were never
              written down as separate deliveries, so they are not listed rather
              than reconstructed from a running total.
            </p>
          ) : null}
          {register?.truncated ? (
            <p className="text-xs text-amber-700 dark:text-amber-500 mt-1.5">
              Showing the most recent {rows.length} of {register.totalCount}{" "}
              deliveries &mdash; the totals above cover only what is listed.
              Narrow the range to see the rest.
            </p>
          ) : null}
        </div>

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <PackageCheck className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No deliveries recorded.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                A GRN is written when stock is received against a purchase
                order, or imported from the distributor&rsquo;s own file.
              </p>
            </div>
          }
        />
      </div>

      <Dialog
        open={openReceipt !== null}
        onOpenChange={(open) => !open && setOpenReceipt(null)}
      >
        <DialogContent className="sm:max-w-[760px]">
          <DialogHeader>
            <DialogTitle>{openReceipt?.code ?? "Delivery"}</DialogTitle>
            <DialogDescription>
              {openReceipt?.supplierName ?? "Supplier not recorded"} &middot;{" "}
              {formatDate(openReceipt?.receiptDate ?? null)}
              {openReceipt?.supplierInvoiceNo
                ? ` · bill ${openReceipt.supplierInvoiceNo}`
                : " · no bill number"}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto">
            {isDetailLoading && !openReceipt?.items ? (
              <p className="text-sm text-gray-500 dark:text-zinc-400 py-6 text-center">
                Loading the lines&hellip;
              </p>
            ) : openReceipt?.items?.length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 dark:text-zinc-400 border-b border-gray-200 dark:border-zinc-800">
                    <th className="py-2 pr-3 font-medium">Item</th>
                    <th className="py-2 px-3 font-medium">Batch</th>
                    <th className="py-2 px-3 font-medium">Expiry</th>
                    <th className="py-2 px-3 font-medium text-right">
                      Charged
                    </th>
                    <th className="py-2 px-3 font-medium text-right">Free</th>
                    <th className="py-2 px-3 font-medium text-right">Rate</th>
                    <th className="py-2 pl-3 font-medium text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {openReceipt.items.map((line) => (
                    <tr
                      key={line.id}
                      className="border-b border-gray-100 dark:border-zinc-900"
                    >
                      <td className="py-2 pr-3 text-gray-900 dark:text-white">
                        {line.medicineName}
                      </td>
                      <td className="py-2 px-3 text-gray-600 dark:text-zinc-400">
                        {line.batchNo ?? "—"}
                      </td>
                      <td className="py-2 px-3 text-gray-600 dark:text-zinc-400">
                        {formatDate(line.expiryDate)}
                      </td>
                      <td className="py-2 px-3 text-right text-gray-900 dark:text-white">
                        {line.chargedQty}
                      </td>
                      <td className="py-2 px-3 text-right text-gray-600 dark:text-zinc-400">
                        {line.freeQty > 0 ? line.freeQty : "—"}
                      </td>
                      <td className="py-2 px-3 text-right text-gray-600 dark:text-zinc-400">
                        {formatINR(line.unitPrice)}
                      </td>
                      <td className="py-2 pl-3 text-right text-gray-900 dark:text-white">
                        {formatINR(line.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-gray-500 dark:text-zinc-400 py-6 text-center">
                This delivery has no lines recorded against it.
              </p>
            )}
          </div>

          {openReceipt?.purchaseOrderId ? (
            <div className="pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setOpenReceipt(null);
                  navigateTo("/pharmacy/purchase-orders");
                }}
              >
                Open {openReceipt.purchaseOrderCode ?? "purchase order"}
              </Button>
            </div>
          ) : null}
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
