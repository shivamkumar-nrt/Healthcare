"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Download,
  IndianRupee,
  CreditCard,
  Printer,
  Send,
  Ban,
  RotateCcw,
  TrendingUp,
  Receipt,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  fetchAllInvoicePages,
  mergeFirstInvoicePage,
} from "./invoice-list-pages";
import { QuickViewInvoice } from "@/components/tenant/features/billing/components/QuickViewInvoice";
import {
  type BillingInvoiceUi,
  buildInvoiceRefundSummary,
  compareInvoicesLatestFirst,
  formatInvoiceDate,
  getGenderInitial,
  getPatientInitials,
  isOutstandingInvoiceStatus,
  matchesInvoiceDateFilter,
  matchesInvoiceStatusFilter,
  normalizeInvoiceRecord,
} from "@/components/tenant/features/billing/billing-invoice.utils";
import { toast } from "sonner";
import { billingService } from "@/services/billing.service";
import { openInlinePdf } from "@/lib/document-pdf";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { Textarea } from "@/components/ui/textarea";
import {
  resolveStatusTone,
  statusToneGround,
  statusToneText,
  type StatusTone,
} from "@/lib/status-tone";
import { displayRef } from "@/lib/display-ref";

type Invoice = BillingInvoiceUi;

/**
 * The invoice states, as tones. Refunded takes the brand colour rather than a
 * tone: money going back to a patient is not a failure and not a success, and
 * it has to stay tellable apart from Cancelled beside it.
 */
const statusTones: Record<string, StatusTone> = {
  Paid: "success",
  Pending: "warning",
  Overdue: "danger",
  Partial: "info",
  Cancelled: "neutral",
  Refunded: "brand",
  "Refund Pending": "info",
};

const statusIcons: Record<string, typeof CheckCircle> = {
  Paid: CheckCircle,
  Pending: Clock,
  Overdue: AlertTriangle,
  Partial: TrendingUp,
  Cancelled: Ban,
  Refunded: RotateCcw,
  "Refund Pending": RotateCcw,
};

function invoiceStatusConfig(status: string) {
  const tone = resolveStatusTone(status, statusTones);
  return {
    bg: statusToneGround(tone),
    text: statusToneText(tone),
    icon: statusIcons[status] ?? Clock,
  };
}

/** How often the open list re-reads its bills, so payments show as they land. */
const INVOICE_LIST_REFRESH_MS = 8000;

export function InvoicesListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  // Refetched on a branch switch: the list is scoped to the selected branch.
  const activeBranchId = activeBranch?.id ?? null;
  const { permissionSlugs, permissionsLoading, can } = useAuth();
  // Hide what the server would refuse: taking a payment needs billing
  // :payment; creating, sending and cancelling a bill need billing:invoice.
  const canRecordPayment = can("finance.billing", "payment");
  const canManageInvoices = can("finance.billing", "invoice");

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("all");
  const [quickViewInvoice, setQuickViewInvoice] = useState<Invoice | null>(
    null
  );
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancellingInvoice, setCancellingInvoice] = useState<Invoice | null>(
    null
  );
  const [isProcessRefundDialogOpen, setIsProcessRefundDialogOpen] =
    useState(false);
  const [processingRefundInvoice, setProcessingRefundInvoice] =
    useState<Invoice | null>(null);
  const [processRefundNotes, setProcessRefundNotes] = useState("");
  const [isProcessingRefund, setIsProcessingRefund] = useState(false);
  const [isRejectRefundDialogOpen, setIsRejectRefundDialogOpen] =
    useState(false);
  const [rejectingRefundInvoice, setRejectingRefundInvoice] =
    useState<Invoice | null>(null);
  const [rejectRefundNotes, setRejectRefundNotes] = useState("");
  const [isRejectingRefund, setIsRejectingRefund] = useState(false);

  /*
   * Kept current while it is on screen: payments are taken at the desk, on
   * the calendars and in the procedure record, and a bill paid there should
   * read Paid here without anyone reloading. Re-read quietly every few
   * seconds and whenever the tab comes back into view.
   */
  useEffect(() => {
    let cancelled = false;
    const loadInvoices = async (quietly = false) => {
      if (!quietly) setIsLoadingInvoices(true);
      try {
        // The full list once; after that only the newest page, which is where
        // a bill paid elsewhere moments ago sits.
        if (quietly) {
          const response = await billingService.getInvoices({ limit: 100 });
          if (cancelled) return;
          const firstPage = response.data.map((invoice) =>
            normalizeInvoiceRecord(invoice)
          );
          setInvoices((current) => mergeFirstInvoicePage(current, firstPage));
          return;
        }
        const rows = await fetchAllInvoicePages((page) =>
          billingService.getInvoices({ page, limit: 100 })
        );
        if (cancelled) return;
        setInvoices(rows.map((invoice) => normalizeInvoiceRecord(invoice)));
      } catch (error) {
        if (cancelled || quietly) return;
        const message =
          error instanceof Error ? error.message : "Failed to load invoices";
        toast.error(message);
      } finally {
        if (!cancelled && !quietly) setIsLoadingInvoices(false);
      }
    };

    void loadInvoices();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void loadInvoices(true);
    }, INVOICE_LIST_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void loadInvoices(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeBranchId]);


  const canManageRefunds = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:finance.billing:refund"),
    [permissionSlugs, permissionsLoading],
  );

  const doctors = useMemo(
    () =>
      [
        ...new Set(
          invoices.map((i) => i.doctorName).filter((name) => Boolean(name))
        ),
      ].sort(),
    [invoices]
  );

  const handleQuickView = (invoice: Invoice) => {
    setQuickViewInvoice(invoice);
    setIsQuickViewOpen(true);
  };

  const handleViewFull = (invoiceId: string) => {
    setIsQuickViewOpen(false);
    navigateTo(
      `/billing/invoices/${invoiceId}`
    );
  };

  const handleRecordPayment = (invoice: Invoice) => {
    setPayingInvoice(invoice);
    setPaymentAmount(String(invoice.amountDue));
    setIsPaymentDialogOpen(true);
  };

  const confirmPayment = async () => {
    if (isRecordingPayment) {
      return;
    }

    if (payingInvoice) {
      const amount = parseFloat(paymentAmount);
      if (isNaN(amount) || amount <= 0) {
        toast.error("Enter a valid amount");
        return;
      }

      setIsRecordingPayment(true);
      try {
        const updated = await billingService.recordManualPayment(
          payingInvoice.id,
          {
            amount,
            method: paymentMethod as
              | "Cash"
              | "Card"
              | "UPI"
              | "Bank Transfer"
              | "Insurance",
          }
        );
        setInvoices((prev) =>
          prev.map((invoice) =>
            invoice.id === updated.id
              ? normalizeInvoiceRecord({ ...invoice, ...updated })
              : invoice
          )
        );
        toast.success(
          `Payment of \u20B9${amount.toLocaleString("en-IN")} recorded for ${payingInvoice.invoiceNumber}`
        );
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to record payment";
        toast.error(message);
        return;
      } finally {
        setIsRecordingPayment(false);
      }
    }
    setIsPaymentDialogOpen(false);
    setPayingInvoice(null);
    setIsQuickViewOpen(false);
  };

  const handleCancel = (invoice: Invoice) => {
    setCancellingInvoice(invoice);
    setIsCancelDialogOpen(true);
  };

  const confirmCancel = async () => {
    if (cancellingInvoice) {
      try {
        const updated = await billingService.cancelInvoice(cancellingInvoice.id);
        setInvoices((prev) =>
          prev.map((invoice) =>
            invoice.id === updated.id
              ? normalizeInvoiceRecord({ ...invoice, ...(updated as Invoice) })
              : invoice
          )
        );
        toast.success(`Invoice ${cancellingInvoice.invoiceNumber} cancelled`);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to cancel invoice";
        toast.error(message);
        return;
      }
    }
    setIsCancelDialogOpen(false);
    setCancellingInvoice(null);
  };

  const applyInvoiceUpdate = (updated: Invoice) => {
    setInvoices((prev) =>
      prev.map((invoice) =>
        invoice.id === updated.id
          ? normalizeInvoiceRecord({ ...invoice, ...updated })
          : invoice,
      ),
    );
  };

  const handleOpenProcessRefund = (invoice: Invoice) => {
    setProcessingRefundInvoice(invoice);
    setProcessRefundNotes("");
    setIsProcessRefundDialogOpen(true);
  };

  const confirmProcessRefund = async () => {
    if (!processingRefundInvoice || isProcessingRefund) {
      return;
    }

    try {
      setIsProcessingRefund(true);
      const updated = await billingService.processRefund(
        processingRefundInvoice.id,
        {
          notes: processRefundNotes.trim() || undefined,
        },
      );
      applyInvoiceUpdate(normalizeInvoiceRecord(updated));
      toast.success(
        `Refund marked complete for ${processingRefundInvoice.invoiceNumber}`,
      );
      setIsProcessRefundDialogOpen(false);
      setProcessingRefundInvoice(null);
      setIsQuickViewOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to process refund",
      );
    } finally {
      setIsProcessingRefund(false);
    }
  };

  const handleOpenRejectRefund = (invoice: Invoice) => {
    setRejectingRefundInvoice(invoice);
    setRejectRefundNotes("");
    setIsRejectRefundDialogOpen(true);
  };

  const confirmRejectRefund = async () => {
    if (!rejectingRefundInvoice || isRejectingRefund) {
      return;
    }

    const notes = rejectRefundNotes.trim();
    if (!notes) {
      toast.error("Rejection note is required");
      return;
    }

    try {
      setIsRejectingRefund(true);
      const updated = await billingService.rejectRefund(
        rejectingRefundInvoice.id,
        { notes },
      );
      applyInvoiceUpdate(normalizeInvoiceRecord(updated));
      toast.success(
        `Refund rejected for ${rejectingRefundInvoice.invoiceNumber}`,
      );
      setIsRejectRefundDialogOpen(false);
      setRejectingRefundInvoice(null);
      setIsQuickViewOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to reject refund",
      );
    } finally {
      setIsRejectingRefund(false);
    }
  };

  const filteredInvoices = useMemo(() => {
    const now = new Date();
    return invoices
      .filter((inv) => {
        const matchesSearch =
          !searchQuery ||
          inv.patientName
            .toLowerCase()
            .includes(searchQuery.toLowerCase()) ||
          inv.doctorName
            .toLowerCase()
            .includes(searchQuery.toLowerCase()) ||
          inv.invoiceNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
          inv.patientNumber
            .toLowerCase()
            .includes(searchQuery.toLowerCase());
        const matchesStatus = matchesInvoiceStatusFilter(inv.status, statusFilter);
        const matchesDoctor =
          doctorFilter === "all" || inv.doctorName === doctorFilter;
        const matchesDate = matchesInvoiceDateFilter(
          inv.date,
          dateFilter,
          now,
        );
        return (
          matchesSearch && matchesStatus && matchesDoctor && matchesDate
        );
      })
      .sort(compareInvoicesLatestFirst);
  }, [invoices, searchQuery, statusFilter, doctorFilter, dateFilter]);

  // Stats
  const stats = useMemo(() => {
    const totalRevenue = invoices
      .filter((i) => i.status === "Paid")
      .reduce((sum, i) => sum + i.total, 0);
    // The same bills the "Pending" status filter lists.
    const pendingAmount = invoices
      .filter((i) => isOutstandingInvoiceStatus(i.status))
      .reduce((sum, i) => sum + i.amountDue, 0);
    const overdueCount = invoices.filter(
      (i) => i.status === "Overdue"
    ).length;
    const totalInvoices = invoices.length;
    return { totalRevenue, pendingAmount, overdueCount, totalInvoices };
  }, [invoices]);

  const formatCurrency = (n: number) =>
    "\u20B9" + n.toLocaleString("en-IN");

  const columns: ColumnDef<Invoice, any>[] = [
    {
      accessorKey: "invoiceNumber",
      header: "Invoice #",
      cell: ({ row }) => {
        const refundSummary = buildInvoiceRefundSummary({
          status: row.original.status,
          refundStatus: row.original.refundStatus,
          refundAmount: row.original.refundAmount,
          refundRequestedDate: row.original.refundRequestedDate,
          refundProcessedDate: row.original.refundProcessedDate,
        });

        return (
          <div className="min-w-0">
            <span
              className="text-xs text-gray-700 dark:text-zinc-300 whitespace-nowrap"
              style={{ fontWeight: 500 }}
            >
              {row.original.invoiceNumber}
            </span>
            {refundSummary ? (
              <div className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 whitespace-nowrap">
                {refundSummary}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => {
        const inv = row.original;
        const initials = getPatientInitials(inv.patientName);
        return (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback
                className="text-white text-[0.625rem]"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  fontWeight: 600,
                }}
              >
                {initials}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div
                className="text-sm text-gray-900 dark:text-white whitespace-nowrap"
                style={{ fontWeight: 500 }}
              >
                {inv.patientName}
              </div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                {inv.patientNumber} &middot; {inv.patientAge ?? "--"}
                {inv.patientAge === null ? "" : "y"} /{" "}
                {getGenderInitial(inv.patientGender)}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "doctorName",
      header: "Doctor",
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div className="min-w-0">
            <div
              className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap"
              style={{ fontWeight: 500 }}
            >
              {inv.doctorName ?? "--"}
            </div>
            <div className="text-xs text-gray-400 dark:text-zinc-500 whitespace-nowrap">
              {inv.department}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div className="whitespace-nowrap">
            <span className="text-sm text-gray-700 dark:text-zinc-300">
              {formatInvoiceDate(inv.date, {
                day: "2-digit",
                month: "short",
              })}
            </span>
            <div className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              Due:{" "}
              {formatInvoiceDate(inv.dueDate, {
                day: "2-digit",
                month: "short",
              })}
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "total",
      header: "Amount",
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <div className="whitespace-nowrap">
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {formatCurrency(inv.total)}
            </span>
            {inv.amountDue > 0 && inv.amountDue < inv.total && (
              <div className="text-[0.6875rem] text-amber-600 dark:text-amber-400">
                Due {formatCurrency(inv.amountDue)}
              </div>
            )}
            {inv.items.length > 0 && (
              <div className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                {inv.items.length} item
                {inv.items.length > 1 ? "s" : ""}
              </div>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = row.original.status;
        const sc = invoiceStatusConfig(s);
        const Icon = sc.icon;
        return (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${sc.bg} ${sc.text}`}
          >
            <Icon className="w-3 h-3 mr-0.5" />
            {s}
          </Badge>
        );
      },
    },
    {
      accessorKey: "paymentMethod",
      header: "Payment",
      cell: ({ row }) => {
        const inv = row.original;
        if (!inv.paymentMethod)
          return (
            <span className="text-xs text-gray-400 dark:text-zinc-500">
              --
            </span>
          );
        return (
          <div className="flex items-center gap-1 text-xs text-gray-600 dark:text-zinc-400 whitespace-nowrap">
            <CreditCard className="w-3.5 h-3.5 text-gray-400" />
            {inv.paymentMethod}
          </div>
        );
      },
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const inv = row.original;
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-gray-400 dark:text-zinc-500"
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
            >
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  handleQuickView(inv);
                }}
              >
                <Eye className="w-4 h-4 mr-2" />
                Quick View
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  handleViewFull(inv.id);
                }}
              >
                <Receipt className="w-4 h-4 mr-2" />
                View Invoice
              </DropdownMenuItem>
              {canRecordPayment &&
                (inv.status === "Pending" ||
                inv.status === "Partial" ||
                inv.status === "Overdue") && (
                <DropdownMenuItem
                  className="text-sm text-gray-700 dark:text-zinc-300"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRecordPayment(inv);
                  }}
                >
                  <IndianRupee className="w-4 h-4 mr-2" />
                  Record Payment
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
              {canManageInvoices && (
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    const updated = await billingService.sendInvoiceToPatient(
                      inv.id,
                    );
                    applyInvoiceUpdate(normalizeInvoiceRecord(updated));
                    toast.success("Invoice sent to patient");
                  } catch (error) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Failed to send invoice",
                    );
                  }
                }}
              >
                <Send className="w-4 h-4 mr-2" />
                Send to Patient
              </DropdownMenuItem>
              )}
              <DropdownMenuItem
                className="text-sm text-gray-700 dark:text-zinc-300"
                onClick={(e) => {
                  e.stopPropagation();
                  openInlinePdf(billingService.getInvoicePdfUrl(inv.id));
                }}
              >
                <Printer className="w-4 h-4 mr-2" />
                Print Invoice
              </DropdownMenuItem>
              {canManageRefunds && inv.status === "Refund Pending" && (
                <>
                  <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
                  <DropdownMenuItem
                    className="text-sm text-sky-600 dark:text-sky-400"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenProcessRefund(inv);
                    }}
                  >
                    <RotateCcw className="w-4 h-4 mr-2" />
                    Mark Refunded
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="text-sm text-red-600 dark:text-red-400"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenRejectRefund(inv);
                    }}
                  >
                    <AlertTriangle className="w-4 h-4 mr-2" />
                    Reject Refund
                  </DropdownMenuItem>
                </>
              )}
              {canManageInvoices &&
                inv.status !== "Cancelled" &&
                inv.status !== "Refunded" &&
                inv.status !== "Refund Pending" && (
                  <>
                    <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
                    <DropdownMenuItem
                      className="text-sm text-red-600 dark:text-red-400"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCancel(inv);
                      }}
                    >
                      <XCircle className="w-4 h-4 mr-2" />
                      Cancel Invoice
                    </DropdownMenuItem>
                  </>
                )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        {/* Search */}
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by patient, doctor, invoice #..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>

        {/* Date Filter */}
        <Select value={dateFilter} onValueChange={setDateFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Date" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Dates</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="week">This Week</SelectItem>
            <SelectItem value="month">This Month</SelectItem>
          </SelectContent>
        </Select>

        {/* Status Filter */}
        <Select
          value={statusFilter}
          onValueChange={setStatusFilter}
        >
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="All Status" />
          </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="Paid">Paid</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Partial">Partial</SelectItem>
              <SelectItem value="Overdue">Overdue</SelectItem>
              <SelectItem value="Refund Pending">Refund Pending</SelectItem>
              <SelectItem value="Cancelled">Cancelled</SelectItem>
              <SelectItem value="Refunded">Refunded</SelectItem>
            </SelectContent>
          </Select>

        {/* Doctor Filter */}
        <Select
          value={doctorFilter}
          onValueChange={setDoctorFilter}
        >
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="All Doctors" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Doctors</SelectItem>
            {doctors.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Billing"
        breadcrumbs={[
          {
            label: "Billing",
            onClick: () =>
              navigateTo("/billing/invoices"),
          },
          { label: "All Invoices" },
        ]}
        actions={[
          {
            label: "Export",
            icon: Download,
            onClick: async () => {
              try {
                // Exactly the rows the list shows under its filters.
                await billingService.exportInvoices(
                  filteredInvoices.map((invoice) => invoice.id),
                );
                toast.success("Invoice export downloaded");
              } catch (error) {
                toast.error(
                  error instanceof Error
                    ? error.message
                    : "Failed to export invoices",
                );
              }
            },
            variant: "outline",
          },
          ...(canManageInvoices
            ? [
                {
                  label: "Create Invoice",
                  icon: Plus,
                  onClick: () =>
                    navigateTo(
                      "/billing/invoices/create"
                    ),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${filteredInvoices.length} invoice${filteredInvoices.length !== 1 ? "s" : ""} found`}
      />

      {/* Revenue Stats */}
      <div className="px-4 pt-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="Total Invoices" value={String(stats.totalInvoices)} />
          <StatCard label="Collected" value={formatCurrency(stats.totalRevenue)} color="#10b981" />
          <StatCard label="Pending" value={formatCurrency(stats.pendingAmount)} color="#f59e0b" />
          <StatCard label="Overdue" value={String(stats.overdueCount)} color="#ef4444" />
        </div>
      </div>

      <div className="p-4">
        {isLoadingInvoices && (
          <div className="text-sm text-gray-500 dark:text-zinc-400 mb-3">
            Loading invoices...
          </div>
        )}
        <DataTable
          columns={columns}
          data={filteredInvoices}
          onRowClick={handleQuickView}
          getRowId={(row) => row.id}
          mobileCard={(invoice) => {
            const inv = invoice;
            const initials = getPatientInitials(inv.patientName);
            const sc =
              invoiceStatusConfig(inv.status);
            const Icon = sc.icon;
            return (
              <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
                {(() => {
                  const refundSummary = buildInvoiceRefundSummary({
                    status: inv.status,
                    refundStatus: inv.refundStatus,
                    refundAmount: inv.refundAmount,
                    refundRequestedDate: inv.refundRequestedDate,
                    refundProcessedDate: inv.refundProcessedDate,
                  });

                  return (
                    <>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <Avatar className="h-9 w-9">
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{
                          backgroundColor: "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <div
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 500 }}
                      >
                        {inv.patientName}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {inv.invoiceNumber} &middot; {inv.patientNumber}
                      </div>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {inv.patientAge ?? "--"}
                        {inv.patientAge === null ? "" : "y"} /{" "}
                        {getGenderInitial(inv.patientGender)}
                      </div>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[0.5625rem] px-1.5 py-0 ${sc.bg} ${sc.text}`}
                  >
                    <Icon className="w-2.5 h-2.5 mr-0.5" />
                    {inv.status}
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                    {inv.doctorName ?? "--"}
                  </span>
                  <span className="text-gray-300 dark:text-zinc-600">
                    &middot;
                  </span>
                  <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {formatInvoiceDate(inv.date, {
                      day: "2-digit",
                      month: "short",
                    })}
                  </span>
                  {inv.paymentMethod && (
                    <>
                      <span className="text-gray-300 dark:text-zinc-600">
                        &middot;
                      </span>
                      <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 flex items-center gap-0.5">
                        <CreditCard className="w-3 h-3" />
                        {inv.paymentMethod}
                      </span>
                    </>
                  )}
                </div>
                {refundSummary ? (
                  <div className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    {refundSummary}
                  </div>
                ) : null}
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    {inv.items.length} item
                    {inv.items.length > 1 ? "s" : ""}
                  </span>
                  <span
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {formatCurrency(inv.total)}
                  </span>
                </div>
                    </>
                  );
                })()}
              </div>
            );
          }}
        />
      </div>

      {/* Quick View */}
      <QuickViewInvoice
        invoice={quickViewInvoice}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={handleViewFull}
        onRecordPayment={canRecordPayment ? handleRecordPayment : undefined}
      />

      {/* Record Payment Dialog */}
      <Dialog
        open={isPaymentDialogOpen}
        onOpenChange={setIsPaymentDialogOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-white" />
              Record Payment
            </DialogTitle>
            <DialogDescription>
              Invoice{" "}
              <span style={{ fontWeight: 600 }}>
                {payingInvoice?.invoiceNumber}
              </span>{" "}
              for{" "}
              <span style={{ fontWeight: 600 }}>
                {payingInvoice?.patientName}
              </span>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Invoice Summary */}
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-zinc-400">
                  Total Amount
                </span>
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {formatCurrency(payingInvoice?.total || 0)}
                </span>
              </div>
              {(payingInvoice?.amountPaid || 0) > 0 && (
                <div className="flex justify-between text-sm mt-1">
                  <span className="text-gray-500 dark:text-zinc-400">
                    Already Paid
                  </span>
                  <span className="text-green-600 dark:text-green-400">
                    {formatCurrency(payingInvoice?.amountPaid || 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm mt-1 pt-1 border-t border-gray-200 dark:border-zinc-800">
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 500 }}
                >
                  Amount Due
                </span>
                <span
                  className="text-amber-600 dark:text-amber-400"
                  style={{ fontWeight: 600 }}
                >
                  {formatCurrency(payingInvoice?.amountDue || 0)}
                </span>
              </div>
            </div>

            {/* Payment Amount */}
            <div className="space-y-1.5">
              <Label className="text-sm text-gray-700 dark:text-zinc-300">
                Payment Amount
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">
                  {"\u20B9"}
                </span>
                <Input
                  type="number"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="pl-8"
                  placeholder="0.00"
                />
              </div>
            </div>

            {/* Payment Method */}
            <div className="space-y-1.5">
              <Label className="text-sm text-gray-700 dark:text-zinc-300">
                Payment Method
              </Label>
              <Select
                value={paymentMethod}
                onValueChange={setPaymentMethod}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UPI">UPI</SelectItem>
                  <SelectItem value="Card">
                    Credit/Debit Card
                  </SelectItem>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="Bank Transfer">
                    Bank Transfer
                  </SelectItem>
                  <SelectItem value="Insurance">
                    Insurance
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsPaymentDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-700"
              disabled={isRecordingPayment}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmPayment}
              className="text-white"
              disabled={isRecordingPayment}
              style={{ backgroundColor: "var(--brand-primary)" }}
              onMouseEnter={(e) =>
                ((e.currentTarget as HTMLElement).style.backgroundColor =
                  "var(--brand-primary-hover)")
              }
              onMouseLeave={(e) =>
                ((e.currentTarget as HTMLElement).style.backgroundColor =
                  "var(--brand-primary)")
              }
            >
              <CheckCircle className="w-4 h-4 mr-1.5" />
              {isRecordingPayment ? "Recording..." : "Confirm Payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel Confirmation Dialog */}
      <Dialog
        open={isCancelDialogOpen}
        onOpenChange={setIsCancelDialogOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Cancel Invoice
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel invoice{" "}
              <span style={{ fontWeight: 600 }}>
                {displayRef(cancellingInvoice?.invoiceNumber, cancellingInvoice?.id)}
              </span>{" "}
              for{" "}
              <span style={{ fontWeight: 600 }}>
                {cancellingInvoice?.patientName}
              </span>
              ? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsCancelDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-700"
            >
              Keep Active
            </Button>
            <Button
              variant="destructive"
              onClick={confirmCancel}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <XCircle className="w-4 h-4 mr-1.5" />
              Cancel Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isProcessRefundDialogOpen}
        onOpenChange={setIsProcessRefundDialogOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-white" />
              Mark Refunded
            </DialogTitle>
            <DialogDescription>
              Confirm refund completion for{" "}
              <span style={{ fontWeight: 600 }}>
                {processingRefundInvoice?.invoiceNumber}
              </span>
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-zinc-400">
                  Refund Amount
                </span>
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {formatCurrency(processingRefundInvoice?.refundAmount || 0)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm text-gray-700 dark:text-zinc-300">
                Processing Note
              </Label>
              <Textarea
                value={processRefundNotes}
                onChange={(e) => setProcessRefundNotes(e.target.value)}
                placeholder="Optional note for internal audit trail"
                rows={4}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsProcessRefundDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-700"
              disabled={isProcessingRefund}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmProcessRefund}
              className="bg-sky-600 hover:bg-sky-700 text-white"
              disabled={isProcessingRefund}
            >
              <RotateCcw className="w-4 h-4 mr-1.5" />
              {isProcessingRefund ? "Processing..." : "Mark Refunded"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={isRejectRefundDialogOpen}
        onOpenChange={setIsRejectRefundDialogOpen}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Reject Refund
            </DialogTitle>
            <DialogDescription>
              Add an internal note before rejecting the refund for{" "}
              <span style={{ fontWeight: 600 }}>
                {rejectingRefundInvoice?.invoiceNumber}
              </span>
              .
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-zinc-400">
                  Refund Amount
                </span>
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {formatCurrency(rejectingRefundInvoice?.refundAmount || 0)}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm text-gray-700 dark:text-zinc-300">
                Rejection Note
              </Label>
              <Textarea
                value={rejectRefundNotes}
                onChange={(e) => setRejectRefundNotes(e.target.value)}
                placeholder="Required internal reason for rejecting this refund"
                rows={4}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsRejectRefundDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-700"
              disabled={isRejectingRefund}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmRejectRefund}
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={isRejectingRefund}
            >
              <AlertTriangle className="w-4 h-4 mr-1.5" />
              {isRejectingRefund ? "Rejecting..." : "Reject Refund"}
            </Button>
          </DialogFooter>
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
  value: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color }}>{value}</div>
      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{label}</div>
    </div>
  );
}





