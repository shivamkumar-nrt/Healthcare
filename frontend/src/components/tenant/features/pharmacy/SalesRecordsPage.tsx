"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Download,
  Eye,
  MoreHorizontal,
  Printer,
  Send,
  Undo2,
  UserRound,
} from "lucide-react";
import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { RaiseCreditNoteDialog } from "@/components/tenant/features/pharmacy/pharmacy-credit-note-ui";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
} from "@/components/ui/sheet-styles";
import {
  pharmacyService,
  type PharmacyPosSale,
  type PharmacyPosSalesFilters,
} from "@/services/pharmacy.service";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { describeInvoiceDispatchFailure } from "@/components/tenant/features/pharmacy/pharmacy-invoice-dispatch";

const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatSignedINR = (value: number) =>
  value < 0 ? `-${formatINR(Math.abs(value))}` : formatINR(value);

const formatCustomerTypeLabel = (value: PharmacyPosSale["customerType"]) =>
  value === "walkin" ? "Walk-in" : "Patient";

const formatSaleDate = (createdAt: string) =>
  new Date(createdAt).toLocaleDateString("en-IN");

const formatSaleTime = (createdAt: string) =>
  new Date(createdAt).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

const compareSalesByDateTimeDesc = (
  left: PharmacyPosSale,
  right: PharmacyPosSale,
) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();

const getDisplayTotals = (sale: PharmacyPosSale) => {
  if (sale.statusLabel !== "Returned") {
    return {
      subtotal: sale.subtotal,
      gstAmount: sale.gstAmount,
      discountAmount: sale.discountAmount,
      totalAmount: sale.totalAmount,
      returnAmount: 0,
    };
  }

  const baseItems =
    sale.originalItems.length > 0 ? sale.originalItems : sale.items;
  const originalSubtotal = baseItems.reduce(
    (sum, item) => sum + item.subtotal,
    0,
  );
  const originalGst = baseItems.reduce((sum, item) => sum + item.gstAmount, 0);
  const originalDiscount = (originalSubtotal * sale.discountPercent) / 100;
  const originalTotal = originalSubtotal + originalGst - originalDiscount;

  return {
    subtotal: originalSubtotal,
    gstAmount: originalGst,
    discountAmount: originalDiscount,
    totalAmount: originalTotal,
    returnAmount: -originalTotal,
  };
};

function printSaleDetail(sale: PharmacyPosSale) {
  const printWindow = window.open("", "_blank", "width=720,height=900");
  if (!printWindow) {
    throw new Error("Popup blocked while opening receipt");
  }

  const rows = sale.items
    .map(
      (item) => `
        <tr>
          <td>${item.medicineName}</td>
          <td style="text-align:center;">${item.qty}</td>
          <td style="text-align:right;">${item.unitPrice.toFixed(2)}</td>
          <td style="text-align:right;">${item.totalAmount.toFixed(2)}</td>
        </tr>`,
    )
    .join("");

  printWindow.document.write(`
    <html>
      <head><title>${sale.code}</title></head>
      <body style="font-family: Arial, sans-serif; padding: 24px;">
        <h2 style="margin:0 0 8px;">Pharmacy Sale Receipt</h2>
        <p style="margin:0 0 16px;">${sale.code} | ${sale.customerName}</p>
        <table style="width:100%; border-collapse:collapse;" border="1" cellpadding="8">
          <thead><tr><th align="left">Item</th><th>Qty</th><th align="right">Price</th><th align="right">Total</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <p style="margin-top:16px;">Subtotal: ${sale.subtotal.toFixed(2)}</p>
        <p>GST: ${sale.gstAmount.toFixed(2)}</p>
        <p>Discount: ${sale.discountAmount.toFixed(2)}</p>
        <p><strong>Total: ${sale.totalAmount.toFixed(2)}</strong></p>
        <p>Paid: ${sale.paidAmount.toFixed(2)}</p>
        <p>Due: ${sale.dueAmount.toFixed(2)}</p>
        <p>Status: ${sale.paymentStatus}</p>
      </body>
    </html>
  `);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
}

export function SalesRecordsPage() {
  const {
    activeBranch,
    availableBranches,
    isHeaderPinned,
    navigateTo,
    setIsHeaderPinned,
  } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { can } = useAuth();
  // POST /pharmacy/credit-notes needs dispensing:issue; the invoice send and
  // the server-side export also admit the sales-records read permission.
  const canDispense = can("pharmacy.dispensing", "issue");
  const canSendOrExport =
    canDispense || can("nav.pharmacy.sales-records", "read");
  const [filters, setFilters] = useState<PharmacyPosSalesFilters>({
    branchId: activeBranch?.id,
    limit: 200,
  });
  const [sales, setSales] = useState<PharmacyPosSale[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSale, setSelectedSale] = useState<PharmacyPosSale | null>(
    null,
  );
  const selectedSaleDisplayTotals = useMemo(
    () => (selectedSale ? getDisplayTotals(selectedSale) : null),
    [selectedSale],
  );

  useEffect(() => {
    setFilters((current) => ({
      ...current,
      branchId: current.branchId ?? activeBranch?.id,
    }));
  }, [activeBranch?.id]);

  /**
   * Lifted out of the effect so a credit note can refresh the list it was
   * raised from. A return changes the bill it came from, and leaving the old
   * figures on screen is how somebody returns the same strip twice.
   */
  const loadSales = useCallback(async () => {
    try {
      setLoading(true);
      const data = await pharmacyService.listPosSales(filters);
      setSales([...data].sort(compareSalesByDateTimeDesc));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load sales records",
      );
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  const summary = useMemo(
    () => ({
      saleCount: sales.filter((item) => item.kind === "Sale").length,
      adjustmentCount: sales.filter((item) => item.kind === "Adjustment")
        .length,
      totalAmount: sales.reduce((sum, item) => sum + item.totalAmount, 0),
    }),
    [sales],
  );

  const handleQuickView = async (saleId: string) => {
    try {
      const sale = await pharmacyService.getPosSale(saleId);
      setSelectedSale(sale);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load sale detail",
      );
    }
  };

  /**
   * Send the bill to the customer (§6).
   *
   * A send that did not happen is reported as plainly as one that did: the
   * pharmacist needs to know whether the patient never consented to WhatsApp
   * or whether the provider was down, because only one of those is worth
   * retrying.
   */
  const handleSendInvoice = useCallback(async (saleId: string) => {
    try {
      const result = await pharmacyService.sendSaleInvoice(saleId);
      if (result.sentChannel) {
        toast.success(
          `Invoice ${result.invoiceNumber} sent on ${
            result.sentChannel === "whatsapp" ? "WhatsApp" : "email"
          }`,
        );
        return;
      }
      toast.error(describeInvoiceDispatchFailure(result));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send the invoice",
      );
    }
    // Stable: the closure reads only module-level `pharmacyService` and
    // `toast`, and the column list below is memoized — an unstable handler
    // would be captured once and never refreshed.
  }, []);

  /**
   * The bill a credit note is being raised against, with its lines loaded.
   *
   * A sale return is a GST credit note and there was no way to raise one
   * anywhere in the product — it existed only on the API. So the credit note
   * register, the refund tracking and the Refunds due report were all built
   * against a document nobody could create, which is why that report was
   * permanently empty.
   */
  const [returnSale, setReturnSale] = useState<PharmacyPosSale | null>(null);
  const [isReturning, setIsReturning] = useState(false);

  const openReturn = useCallback(async (saleId: string) => {
    try {
      // Fetched rather than taken from the row: the list carries totals, and a
      // line-by-line return needs the lines.
      setReturnSale(await pharmacyService.getPosSale(saleId));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to open the bill",
      );
    }
  }, []);

  const handleRaiseCreditNote = useCallback(
    async (payload: {
      items: Array<{ saleItemId: string; qty: number }>;
      reason?: string;
      refundMethod?: string;
      notes?: string;
    }) => {
      if (!returnSale) return;
      setIsReturning(true);
      try {
        const note = await pharmacyService.createCreditNote({
          saleId: returnSale.id,
          ...payload,
        });
        toast.success(
          payload.refundMethod
            ? `${note.noteNumber} raised and refunded.`
            : `${note.noteNumber} raised — the refund is owed and will show on Refunds due.`,
        );
        setReturnSale(null);
        await loadSales();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to raise the credit note",
        );
      } finally {
        setIsReturning(false);
      }
    },
    [returnSale, loadSales],
  );

  const columns = useMemo<ColumnDef<PharmacyPosSale>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Sale",
        cell: ({ row }) => (
          <p className="text-sm font-medium text-gray-900 dark:text-white">
            {row.original.code}
          </p>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {formatSaleDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "time",
        accessorFn: (row) => row.createdAt,
        header: "Time",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {formatSaleTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: "customerName",
        header: "Customer",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.customerName}
            </p>
            <p className="text-xs capitalize text-gray-500 dark:text-zinc-400">
              {formatCustomerTypeLabel(row.original.customerType)}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "customerType",
        header: "Type",
        cell: ({ row }) => (
          <span
            className={`inline-flex rounded-full px-2 py-1 text-[0.625rem] font-medium ${
              row.original.customerType === "walkin"
                ? "bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300"
                : "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300"
            }`}
          >
            {formatCustomerTypeLabel(row.original.customerType)}
          </span>
        ),
      },
      {
        accessorKey: "paymentMethod",
        header: "Payment",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.paymentMethod}
            </p>
            {row.original.paymentStatus !== "Paid" ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                {row.original.paymentStatus}
              </p>
            ) : null}
          </div>
        ),
      },
      {
        accessorKey: "itemCount",
        header: "Items",
        cell: ({ row }) =>
          row.original.originalItemCount || row.original.itemCount,
      },
      {
        accessorKey: "totalAmount",
        header: "Total",
        cell: ({ row }) => (
          <span className="font-semibold text-gray-900 dark:text-white">
            {formatSignedINR(getDisplayTotals(row.original).totalAmount)}
            {row.original.dueAmount > 0 ? (
              <span className="block text-xs font-normal text-amber-600 dark:text-amber-400">
                Due {formatINR(row.original.dueAmount)}
              </span>
            ) : null}
          </span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem
                onClick={() => void handleQuickView(row.original.id)}
              >
                <Eye className="mr-2 h-4 w-4" />
                View Detail
              </DropdownMenuItem>
              {/* An adjustment is already a reversal; returning against one
                  would be reversing a reversal, which is not a thing anybody
                  means to do. */}
              {canDispense && row.original.kind === "Sale" ? (
                <DropdownMenuItem
                  onClick={() => void openReturn(row.original.id)}
                >
                  <Undo2 className="mr-2 h-4 w-4" />
                  Return / credit note
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuItem
                onClick={async () => {
                  try {
                    const sale = await pharmacyService.getPosSale(
                      row.original.id,
                    );
                    printSaleDetail(sale);
                  } catch (error) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Failed to reprint receipt",
                    );
                  }
                }}
              >
                <Printer className="mr-2 h-4 w-4" />
                Reprint
              </DropdownMenuItem>
              {canSendOrExport ? (
                <DropdownMenuItem
                  onClick={() => void handleSendInvoice(row.original.id)}
                >
                  <Send className="mr-2 h-4 w-4" />
                  Send Invoice
                </DropdownMenuItem>
              ) : null}
              {row.original.patientId ? (
                <DropdownMenuItem
                  onClick={() => {
                    if (row.original.patientId) {
                      openPatientDetail(
                        row.original.patientId,
                        row.original.customerName,
                      );
                    }
                  }}
                >
                  <UserRound className="mr-2 h-4 w-4" />
                  View Patient
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [
      navigateTo,
      openPatientDetail,
      handleSendInvoice,
      canDispense,
      canSendOrExport,
    ],
  );

  const filterPanel = (
    <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Input
          value={filters.search ?? ""}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              search: event.target.value,
            }))
          }
          placeholder="Search code or customer"
        />
        <Select
          value={filters.branchId ?? "all"}
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              branchId: value === "all" ? undefined : value,
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Branch" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All branches</SelectItem>
            {availableBranches.map((branch) => (
              <SelectItem key={branch.id} value={branch.id}>
                {branch.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={filters.kind ?? "all"}
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              kind:
                value === "all" ? undefined : (value as "Sale" | "Adjustment"),
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Sale type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="Sale">Sale</SelectItem>
            <SelectItem value="Adjustment">Adjustment</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={
            filters.linkedPrescription === undefined
              ? "all"
              : String(filters.linkedPrescription)
          }
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              linkedPrescription:
                value === "all" ? undefined : value === "true",
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Prescription link" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sales</SelectItem>
            <SelectItem value="true">Prescription linked</SelectItem>
            <SelectItem value="false">Walk-in only</SelectItem>
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={filters.dateFrom ?? ""}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              dateFrom: event.target.value || undefined,
            }))
          }
        />
        <Input
          type="date"
          value={filters.dateTo ?? ""}
          onChange={(event) =>
            setFilters((current) => ({
              ...current,
              dateTo: event.target.value || undefined,
            }))
          }
        />
        <Select
          value={filters.customerType ?? "all"}
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              customerType:
                value === "all" ? undefined : (value as "walkin" | "patient"),
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Customer type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All customers</SelectItem>
            <SelectItem value="walkin">Walk-in</SelectItem>
            <SelectItem value="patient">Patient</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={filters.paymentMethod ?? "all"}
          onValueChange={(value) =>
            setFilters((current) => ({
              ...current,
              paymentMethod:
                value === "all"
                  ? undefined
                  : (value as "Cash" | "Card" | "UPI"),
            }))
          }
        >
          <SelectTrigger>
            <SelectValue placeholder="Payment method" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All methods</SelectItem>
            <SelectItem value="Cash">Cash</SelectItem>
            <SelectItem value="Card">Card</SelectItem>
            <SelectItem value="UPI">UPI</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Sales Records"
        breadcrumbs={[{ label: "Pharmacy" }, { label: "Sales Records" }]}
        actions={[
          ...(canSendOrExport
            ? [
                {
                  label: "Export",
                  icon: Download,
                  onClick: () => void pharmacyService.exportPosSales(filters),
                  variant: "outline" as const,
                },
              ]
            : []),
          {
            label: "Sales Dashboard",
            icon: Eye,
            onClick: () => navigateTo("/pharmacy/sales-dashboard"),
            variant: "primary" as const,
          },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
            <p className="text-xs font-medium text-gray-500 dark:text-zinc-400">
              Sales
            </p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary.saleCount}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
            <p className="text-xs font-medium text-gray-500 dark:text-zinc-400">
              Adjustments
            </p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">
              {summary.adjustmentCount}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
            <p className="text-xs font-medium text-gray-500 dark:text-zinc-400">
              Total Value
            </p>
            <p className="text-2xl font-bold text-gray-900 dark:text-white">
              {formatINR(summary.totalAmount)}
            </p>
          </div>
        </div>

        {returnSale ? (
          <RaiseCreditNoteDialog
            sale={returnSale}
            onCancel={() => setReturnSale(null)}
            onSubmit={handleRaiseCreditNote}
            submitting={isReturning}
          />
        ) : null}

        <DataTable
          columns={columns}
          data={sales}
          onRowClick={(sale) => {
            void handleQuickView(sale.id);
          }}
          loading={loading}
          loadingText="Loading sales records..."
          emptyState={
            <div className="py-10 text-center text-sm text-gray-500 dark:text-zinc-400">
              No POS sales found for the selected filters.
            </div>
          }
        />
      </div>

      <Sheet
        open={selectedSale !== null}
        onOpenChange={() => setSelectedSale(null)}
      >
        <SheetContent className="w-full gap-0 overflow-hidden border-l border-gray-200 bg-white p-0 dark:border-zinc-800 dark:bg-black sm:max-w-lg">
          {selectedSale ? (
            <>
              <SheetHeader variant="brand">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <SheetTitle>
                      {selectedSale.code}
                    </SheetTitle>
                    <SheetDescription>
                      {new Date(selectedSale.createdAt).toLocaleString("en-IN")}
                    </SheetDescription>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[0.625rem] ${SHEET_BRAND_HEADER_CHIP_CLASS} ${
                      selectedSale.statusLabel === "Returned"
                        ? "text-rose-600"
                        : selectedSale.statusLabel === "Adjusted" ||
                            selectedSale.statusLabel === "Adjustment"
                          ? "text-amber-600"
                          : "text-[var(--brand-primary)]"
                    }`}
                  >
                    {selectedSale.statusLabel}
                  </Badge>
                </div>
              </SheetHeader>

              <div className="flex-1 overflow-y-auto">
                <div className="border-b border-gray-200 p-4 dark:border-zinc-800">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-lg bg-gray-50 px-3 py-3 dark:bg-zinc-900">
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        Customer
                      </p>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {selectedSale.customerName}
                      </p>
                      <p className="text-[0.6875rem] capitalize text-gray-500 dark:text-zinc-400">
                        {selectedSale.customerType}
                      </p>
                    </div>
                    <div className="rounded-lg bg-gray-50 px-3 py-3 dark:bg-zinc-900">
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        Payment
                      </p>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {selectedSale.paymentMethod}
                      </p>
                      {selectedSale.paymentStatus !== "Paid" ? (
                        <p className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
                          {selectedSale.paymentStatus}
                        </p>
                      ) : null}
                    </div>
                    <div className="rounded-lg bg-gray-50 px-3 py-3 dark:bg-zinc-900">
                      <p className="text-xs text-gray-500 dark:text-zinc-400">
                        Total
                      </p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">
                        {formatSignedINR(
                          selectedSaleDisplayTotals?.totalAmount ?? 0,
                        )}
                      </p>
                      {selectedSale.dueAmount > 0 ? (
                        <p className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
                          Due {formatINR(selectedSale.dueAmount)}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="border-b border-gray-200 p-4 dark:border-zinc-800">
                  <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                    Original Sale Items (
                    {selectedSale.originalItems.length ||
                      selectedSale.items.length}
                    )
                  </h4>
                  <div className="space-y-2">
                    {(selectedSale.originalItems.length > 0
                      ? selectedSale.originalItems
                      : selectedSale.items
                    ).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800"
                      >
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">
                            {item.medicineName}
                          </p>
                          <p className="text-xs text-gray-500 dark:text-zinc-400">
                            Qty {item.qty} • {formatINR(item.unitPrice)} each
                          </p>
                        </div>
                        <span className="text-sm font-semibold text-gray-900 dark:text-white">
                          {formatINR(item.totalAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {selectedSale.adjustments.length > 0 ? (
                  <div className="border-b border-gray-200 p-4 dark:border-zinc-800">
                    <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                      Adjustments
                    </h4>
                    <div className="space-y-3">
                      {selectedSale.adjustments.map((adjustment) => (
                        <div
                          key={`${adjustment.label}-${adjustment.createdAt}`}
                          className="rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800"
                        >
                          <div className="mb-2 flex items-center justify-between gap-3">
                            <Badge
                              variant="outline"
                              className={`text-[0.625rem] ${
                                adjustment.label === "Returned"
                                  ? "border-rose-200 bg-rose-500/10 text-rose-600 dark:border-rose-800 dark:text-rose-400"
                                  : "border-amber-200 bg-amber-500/10 text-amber-600 dark:border-amber-800 dark:text-amber-400"
                              }`}
                            >
                              {adjustment.label}
                            </Badge>
                            <span className="text-xs text-gray-500 dark:text-zinc-400">
                              {new Date(adjustment.createdAt).toLocaleString(
                                "en-IN",
                              )}
                            </span>
                          </div>
                          <div className="space-y-2">
                            {adjustment.items.map((item) => (
                              <div
                                key={`${adjustment.createdAt}-${item.id}`}
                                className="flex items-start justify-between rounded-lg bg-gray-50 px-3 py-2 dark:bg-zinc-900"
                              >
                                <div>
                                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                                    {item.medicineName}
                                  </p>
                                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                                    {formatINR(item.unitPrice)} each
                                  </p>
                                </div>
                                <span
                                  className={`text-sm font-semibold ${
                                    item.qty < 0
                                      ? "text-rose-600 dark:text-rose-400"
                                      : "text-amber-600 dark:text-amber-400"
                                  }`}
                                >
                                  {item.qty < 0 ? "" : "+"}
                                  {item.qty}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div className="p-4">
                  <div className="space-y-2 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 dark:text-zinc-400">
                        Subtotal
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white">
                        {formatSignedINR(
                          selectedSaleDisplayTotals?.subtotal ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 dark:text-zinc-400">
                        GST
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white">
                        {formatSignedINR(
                          selectedSaleDisplayTotals?.gstAmount ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 dark:text-zinc-400">
                        Discount
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white">
                        {formatSignedINR(
                          selectedSaleDisplayTotals?.discountAmount ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-gray-200 pt-2 text-sm dark:border-zinc-800">
                      <span className="font-semibold text-gray-900 dark:text-white">
                        Total
                      </span>
                      <span className="font-semibold text-gray-900 dark:text-white">
                        {formatSignedINR(
                          selectedSaleDisplayTotals?.totalAmount ?? 0,
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-500 dark:text-zinc-400">
                        Paid
                      </span>
                      <span className="font-medium text-gray-900 dark:text-white">
                        {formatINR(selectedSale.paidAmount)}
                      </span>
                    </div>
                    {selectedSale.dueAmount > 0 ? (
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          Due
                        </span>
                        <span className="font-semibold text-amber-600 dark:text-amber-400">
                          {formatINR(selectedSale.dueAmount)}
                        </span>
                      </div>
                    ) : null}
                    {selectedSaleDisplayTotals &&
                    selectedSaleDisplayTotals.returnAmount !== 0 ? (
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          Return
                        </span>
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {formatSignedINR(
                            selectedSaleDisplayTotals.returnAmount,
                          )}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
