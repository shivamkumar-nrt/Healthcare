"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { invoiceTaxRows } from "./invoice-tax.helpers";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  ArrowLeft,
  Calendar,
  Clock,
  CreditCard,
  Hash,
  IndianRupee,
  MapPin,
  Printer,
  Send,
  Stethoscope,
  CheckCircle,
  AlertTriangle,
  FileText,
  Phone,
  Mail,
  Receipt,
  RotateCcw,
  XCircle,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  type BillingInvoiceUi,
  buildInvoiceRefundSummary,
  formatInvoiceDate,
  formatInvoiceDateTime,
  getGenderInitial,
  getPatientInitials,
  normalizeInvoiceRecord,
} from "@/components/tenant/features/billing/billing-invoice.utils";
import { billingService } from "@/services/billing.service";
import { openInlinePdf } from "@/lib/document-pdf";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { stripInternalRefs } from "@/lib/display-ref";

type Invoice = BillingInvoiceUi;

const statusConfig: Record<string, { color: string; bg: string; icon: any; label: string }> = {
  Paid: { color: "#10b981", bg: "rgba(16,185,129,0.12)", icon: CheckCircle, label: "Paid" },
  Pending: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)", icon: Clock, label: "Pending" },
  Overdue: { color: "#ef4444", bg: "rgba(239,68,68,0.12)", icon: AlertTriangle, label: "Overdue" },
  Partial: { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)", icon: IndianRupee, label: "Partial Payment" },
  Cancelled: { color: "#6b7280", bg: "rgba(107,114,128,0.12)", icon: XCircle, label: "Cancelled" },
  "Refund Pending": { color: "#0ea5e9", bg: "rgba(14,165,233,0.12)", icon: RotateCcw, label: "Refund Pending" },
  Refunded: { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)", icon: RotateCcw, label: "Refunded" },
};

export function ViewInvoicePage() {
  const params = useParams<{ id?: string }>();
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, can } = useAuth();

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(id));
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);
  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [isProcessRefundDialogOpen, setIsProcessRefundDialogOpen] =
    useState(false);
  const [processRefundNotes, setProcessRefundNotes] = useState("");
  const [isProcessingRefund, setIsProcessingRefund] = useState(false);
  const [isRejectRefundDialogOpen, setIsRejectRefundDialogOpen] =
    useState(false);
  const [rejectRefundNotes, setRejectRefundNotes] = useState("");
  const [isRejectingRefund, setIsRejectingRefund] = useState(false);

  useEffect(() => {
    let active = true;

    const loadInvoice = async () => {
      if (!id) {
        setInvoice(null);
        setHasLoaded(true);
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        const detail = await billingService.getInvoiceById(id);
        if (!active) return;
        setInvoice(normalizeInvoiceRecord(detail));
      } catch (error) {
        if (!active) return;
        setInvoice(null);
        toast.error(
          error instanceof Error ? error.message : "Failed to load invoice",
        );
      } finally {
        if (active) {
          setHasLoaded(true);
          setIsLoading(false);
        }
      }
    };

    void loadInvoice();

    return () => {
      active = false;
    };
  }, [id]);

  if (isLoading && !invoice) {
    return null;
  }

  if (!invoice && hasLoaded) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <Receipt className="w-12 h-12 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
          <p className="text-sm text-gray-500 dark:text-zinc-400">Invoice not found</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => navigateTo("/billing/invoices")}
          >
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Invoices
          </Button>
        </div>
      </div>
    );
  }

  if (!invoice) {
    return null;
  }

  const canManageRefunds =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:finance.billing:refund");
  // Sending the bill needs billing:invoice; taking a payment needs
  // billing:payment. Hidden for anyone the server would refuse.
  const canSendInvoice = can("finance.billing", "invoice");
  const canRecordPayment = can("finance.billing", "payment");
  const sc = statusConfig[invoice.status] || statusConfig["Pending"];
  const StatusIcon = sc.icon;
  const initials = getPatientInitials(invoice.patientName);
  const refundSummary = buildInvoiceRefundSummary({
    status: invoice.status,
    refundStatus: invoice.refundStatus,
    refundAmount: invoice.refundAmount,
    refundRequestedDate: invoice.refundRequestedDate,
    refundProcessedDate: invoice.refundProcessedDate,
  });

  const formatDate = (d: string | null) =>
    formatInvoiceDate(d, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const formatCurrency = (n: number) =>
    "\u20B9" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  const confirmPayment = async () => {
    const amount = parseFloat(paymentAmount);
    if (isNaN(amount) || amount <= 0) {
      toast.error("Enter a valid amount");
      return;
    }

    try {
      setIsRecordingPayment(true);
      const updated = await billingService.recordManualPayment(invoice.id, {
        amount,
        method: paymentMethod as
          | "Cash"
          | "Card"
          | "UPI"
          | "Bank Transfer"
          | "Insurance",
      });
      setInvoice(normalizeInvoiceRecord(updated));
      toast.success(
        `Payment of ${formatCurrency(amount)} recorded for ${invoice.invoiceNumber}`,
      );
      setIsPaymentDialogOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record payment",
      );
    } finally {
      setIsRecordingPayment(false);
    }
  };

  const confirmProcessRefund = async () => {
    if (!invoice || isProcessingRefund) {
      return;
    }

    try {
      setIsProcessingRefund(true);
      const updated = await billingService.processRefund(invoice.id, {
        notes: processRefundNotes.trim() || undefined,
      });
      setInvoice(normalizeInvoiceRecord(updated));
      toast.success(`Refund marked complete for ${invoice.invoiceNumber}`);
      setIsProcessRefundDialogOpen(false);
      setProcessRefundNotes("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to process refund",
      );
    } finally {
      setIsProcessingRefund(false);
    }
  };

  const confirmRejectRefund = async () => {
    if (!invoice || isRejectingRefund) {
      return;
    }

    const notes = rejectRefundNotes.trim();
    if (!notes) {
      toast.error("Rejection note is required");
      return;
    }

    try {
      setIsRejectingRefund(true);
      const updated = await billingService.rejectRefund(invoice.id, { notes });
      setInvoice(normalizeInvoiceRecord(updated));
      toast.success(`Refund rejected for ${invoice.invoiceNumber}`);
      setIsRejectRefundDialogOpen(false);
      setRejectRefundNotes("");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to reject refund",
      );
    } finally {
      setIsRejectingRefund(false);
    }
  };

  const handleSendInvoice = async () => {
    if (!invoice) return;

    try {
      const updated = await billingService.sendInvoiceToPatient(invoice.id);
      setInvoice(normalizeInvoiceRecord(updated));
      toast.success("Invoice sent to patient");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send invoice",
      );
    }
  };

  const paymentHistory =
    invoice.payments.length > 0
      ? invoice.payments
      : invoice.paymentDate && invoice.amountPaid > 0
        ? [
            {
              id: "latest-payment",
              paidAt: invoice.paymentDate,
              amount: invoice.amountPaid,
              method: invoice.paymentMethod || "--",
              source: "--",
              status: "success",
              transactionReference: invoice.transactionId,
              gatewayPaymentId: null,
              notes: null,
              recordedBy: null,
            },
          ]
        : [];

  const paidPercent = invoice.total > 0 ? Math.min(100, (invoice.amountPaid / invoice.total) * 100) : 0;
  const paidBarColor = invoice.status === "Paid" ? "#10b981" : invoice.status === "Overdue" ? "#ef4444" : "var(--brand-primary)";
  const overdueDays = invoice.dueDate
    ? Math.max(
        0,
        Math.ceil(
          (new Date("2026-03-13").getTime() - new Date(invoice.dueDate).getTime()) /
            (1000 * 60 * 60 * 24),
        ),
      )
    : 0;

  return (
    <>
      <PageHeader
        title="Invoice"
        breadcrumbs={[
          { label: "Billing", onClick: () => navigateTo("/billing/invoices") },
          { label: "Invoices", onClick: () => navigateTo("/billing/invoices") },
          { label: invoice.invoiceNumber },
        ]}
        actions={[
          { label: "Back", icon: ArrowLeft, onClick: () => navigateTo("/billing/invoices"), variant: "outline" },
          {
            label: "Print",
            icon: Printer,
            onClick: () => openInlinePdf(billingService.getInvoicePdfUrl(invoice.id)),
            variant: "outline",
          },
          ...(canSendInvoice
            ? [{ label: "Send", icon: Send, onClick: handleSendInvoice, variant: "outline" as const }]
            : []),
          ...(invoice.status === "Refund Pending" && canManageRefunds
            ? [
                {
                  label: "Mark Refunded",
                  icon: RotateCcw,
                  onClick: () => setIsProcessRefundDialogOpen(true),
                  variant: "outline" as const,
                },
                {
                  label: "Reject Refund",
                  icon: AlertTriangle,
                  onClick: () => setIsRejectRefundDialogOpen(true),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canRecordPayment &&
          (invoice.status === "Pending" || invoice.status === "Partial" || invoice.status === "Overdue")
            ? [{
                label: "Record Payment",
                icon: IndianRupee,
                onClick: () => {
                  setPaymentAmount(String(invoice.amountDue));
                  setIsPaymentDialogOpen(true);
                },
                variant: "primary" as const,
              }]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Top Info Bar */}
        <Card className="p-4 border-gray-200 dark:border-zinc-800">
          <div className="flex flex-wrap items-start gap-6">
            {/* Invoice Identity */}
            <div className="flex items-center gap-3">
              <div
                className="w-12 h-12 rounded-lg flex items-center justify-center"
                style={{ backgroundColor: sc.bg }}
              >
                <Receipt className="w-6 h-6" style={{ color: sc.color }} />
              </div>
              <div>
                <h2 className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                  {invoice.invoiceNumber}
                </h2>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {formatDate(invoice.date)} &middot; Due: {formatDate(invoice.dueDate)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 ml-auto">
              <Badge
                variant="outline"
                className="text-xs border-0 gap-1 px-2.5 py-1"
                style={{ backgroundColor: sc.bg, color: sc.color, fontWeight: 600 }}
              >
                <StatusIcon className="w-3 h-3" />
                {sc.label}
              </Badge>
              {invoice.status === "Overdue" && (
                <span className="text-[0.625rem] text-red-500" style={{ fontWeight: 500 }}>
                  {overdueDays} days overdue
                </span>
              )}
            </div>
          </div>
        </Card>

        {/* Main Grid */}
        <div className="grid lg:grid-cols-3 gap-4">
          {/* Left Column — 2 cols */}
          <div className="lg:col-span-2 space-y-4">
            {/* Amount Summary */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                Amount Summary
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 text-center">
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Total</p>
                  <p className="text-lg text-gray-900 dark:text-white mt-0.5" style={{ fontWeight: 700 }}>
                    {formatCurrency(invoice.total)}
                  </p>
                </div>
                <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 text-center">
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Paid</p>
                  <p className="text-lg mt-0.5" style={{ fontWeight: 700, color: "#10b981" }}>
                    {formatCurrency(invoice.amountPaid)}
                  </p>
                </div>
                <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 text-center">
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">Due</p>
                  <p
                    className="text-lg mt-0.5"
                    style={{ fontWeight: 700, color: invoice.amountDue > 0 ? "#f59e0b" : "#10b981" }}
                  >
                    {formatCurrency(invoice.amountDue)}
                  </p>
                </div>
              </div>
              {/* Payment Progress Bar */}
              {invoice.status !== "Cancelled" &&
                invoice.status !== "Refunded" &&
                invoice.status !== "Refund Pending" && (
                <div className="mt-3">
                  <div className="flex items-center justify-between text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1">
                    <span>Payment Progress</span>
                    <span>{Math.round(paidPercent)}%</span>
                  </div>
                  <div className="w-full h-2 bg-gray-200 dark:bg-zinc-700 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${paidPercent}%`, backgroundColor: paidBarColor }}
                    />
                  </div>
                </div>
              )}
            </Card>

            {invoice.refundStatus && (
              <Card className="p-4 border-gray-200 dark:border-zinc-800">
                <h3
                  className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3"
                  style={{ fontWeight: 600 }}
                >
                  Refund Summary
                </h3>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">
                      Refund Status
                    </p>
                    <p
                      className="text-sm text-gray-900 dark:text-white mt-0.5"
                      style={{ fontWeight: 600 }}
                    >
                      {invoice.refundStatus}
                    </p>
                  </div>
                  <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">
                      Refund Amount
                    </p>
                    <p
                      className="text-sm text-gray-900 dark:text-white mt-0.5"
                      style={{ fontWeight: 600 }}
                    >
                      {formatCurrency(invoice.refundAmount || 0)}
                    </p>
                  </div>
                  <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">
                      Requested On
                    </p>
                    <p className="text-sm text-gray-900 dark:text-white mt-0.5">
                      {formatDate(invoice.refundRequestedDate)}
                    </p>
                  </div>
                  <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase">
                      Processed On
                    </p>
                    <p className="text-sm text-gray-900 dark:text-white mt-0.5">
                      {formatDate(invoice.refundProcessedDate)}
                    </p>
                  </div>
                </div>
                {refundSummary ? (
                  <p className="mt-3 text-xs text-gray-500 dark:text-zinc-400">
                    {refundSummary}
                  </p>
                ) : null}
              </Card>
            )}

            {/* Line Items */}
            <Card className="border-gray-200 dark:border-zinc-800 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50">
                <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Line Items ({invoice.items.length})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-8" style={{ fontWeight: 600 }}>#</th>
                      <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5" style={{ fontWeight: 600 }}>Description</th>
                      <th className="text-center text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-16" style={{ fontWeight: 600 }}>Qty</th>
                      <th className="text-right text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-24" style={{ fontWeight: 600 }}>Rate</th>
                      <th className="text-right text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-20" style={{ fontWeight: 600 }}>GST</th>
                      <th className="text-right text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-28" style={{ fontWeight: 600 }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoice.items.map((item, idx) => (
                      <tr key={idx} className="border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                        <td className="px-4 py-3 text-xs text-gray-400 dark:text-zinc-500">{idx + 1}</td>
                        <td className="px-4 py-3 text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                          <div className="flex items-center gap-2">
                            <span>{item.description}</span>
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[0.5625rem] uppercase tracking-wider"
                              style={
                                item.serviceType === "consultation_fee"
                                  ? { backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)", color: "var(--brand-primary)", fontWeight: 600 }
                                  : { backgroundColor: "rgba(107,114,128,0.12)", color: "#6b7280", fontWeight: 600 }
                              }
                            >
                              {item.serviceType === "consultation_fee" ? "Consultation" : "Charge"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400 text-center">{item.qty}</td>
                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400 text-right">{formatCurrency(item.rate)}</td>
                        <td className="px-4 py-3 text-xs text-gray-500 dark:text-zinc-400 text-right">
                          {item.gstPercent ? `${item.gstPercent}%` : "Exempt"}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-900 dark:text-white text-right" style={{ fontWeight: 500 }}>{formatCurrency(item.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="border-t border-gray-200 dark:border-zinc-800 px-4 py-3 bg-gray-50/50 dark:bg-zinc-900/30">
                <div className="flex flex-col items-end gap-1.5">
                  <div className="flex items-center justify-between w-48">
                    <span className="text-xs text-gray-500 dark:text-zinc-400">Subtotal</span>
                    <span className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{formatCurrency(invoice.subtotal)}</span>
                  </div>
                  {invoice.discount > 0 && (
                    <div className="flex items-center justify-between w-48">
                      <span className="text-xs text-green-600">Discount</span>
                      <span className="text-xs text-green-600" style={{ fontWeight: 500 }}>−{formatCurrency(invoice.discount)}</span>
                    </div>
                  )}
                  {invoiceTaxRows(invoice).map((row) => (
                    <div key={row.label} className="flex items-center justify-between w-48">
                      <span className="text-xs text-gray-500 dark:text-zinc-400">{row.label}</span>
                      <span className="text-xs text-gray-700 dark:text-zinc-300">+{formatCurrency(row.amount)}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between w-48 pt-2 mt-1 border-t-2" style={{ borderColor: "var(--brand-primary)" }}>
                    <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Total</span>
                    <span className="text-sm" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>{formatCurrency(invoice.total)}</span>
                  </div>
                </div>
              </div>
            </Card>

            {/* Payment History */}
            {paymentHistory.length > 0 && (
              <Card className="border-gray-200 dark:border-zinc-800 overflow-hidden">
                <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50">
                  <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                    Payment History ({paymentHistory.length})
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-zinc-800">
                        <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5" style={{ fontWeight: 600 }}>Received On</th>
                        <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-28" style={{ fontWeight: 600 }}>Method</th>
                        <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-40" style={{ fontWeight: 600 }}>Reference</th>
                        <th className="text-left text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-44" style={{ fontWeight: 600 }}>Recorded By</th>
                        <th className="text-right text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider px-4 py-2.5 w-28" style={{ fontWeight: 600 }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paymentHistory.map((p, idx) => {
                        const reference =
                          p.transactionReference || p.gatewayPaymentId || "--";
                        return (
                          <tr
                            key={p.id || `${p.paidAt ?? "payment"}-${idx}`}
                            className="border-b border-gray-100 dark:border-zinc-800 last:border-b-0"
                          >
                            <td className="px-4 py-3 text-sm text-gray-900 dark:text-white">
                              {formatInvoiceDateTime(p.paidAt)}
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                              {p.method}
                              {/* The note typed at Collect payment (07-12-2026). */}
                              {p.notes ? (
                                <div className="mt-0.5 max-w-xs whitespace-pre-wrap break-words text-xs italic text-gray-500 dark:text-zinc-400">
                                  {p.notes}
                                </div>
                              ) : null}
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                              {reference}
                            </td>
                            <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                              {p.recordedBy || "--"}
                            </td>
                            <td className="px-4 py-3 text-sm text-right" style={{ fontWeight: 600, color: "#10b981" }}>
                              {formatCurrency(p.amount)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* Notes */}
            {stripInternalRefs(invoice.notes) && (
              <Card className="p-4 border-gray-200 dark:border-zinc-800">
                <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-2" style={{ fontWeight: 600 }}>
                  Notes
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400">{stripInternalRefs(invoice.notes)}</p>
              </Card>
            )}
          </div>

          {/* Right Column — Sidebar */}
          <div className="space-y-4">
            {/* Patient Info */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                Patient
              </h3>
              <div className="flex items-center gap-3 mb-3">
                <Avatar className="h-10 w-10">
                  <AvatarFallback
                    className="text-white text-xs"
                    style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                  >
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                    {invoice.patientName}
                  </p>
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    {invoice.patientNumber} &middot; {invoice.patientAge ?? "--"}
                    {invoice.patientAge === null ? "" : "y"} /{" "}
                    {getGenderInitial(invoice.patientGender)}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {[
                  { icon: Phone, label: "Phone", value: invoice.patientPhone },
                  { icon: Mail, label: "Email", value: invoice.patientEmail },
                ].map((item) => (
                  <div key={item.label} className="flex items-center gap-2 p-2 rounded bg-gray-50 dark:bg-zinc-900">
                    <item.icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 shrink-0" />
                    <span className="text-xs text-gray-700 dark:text-zinc-300 truncate">
                      {item.value ?? "--"}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Consultation Details */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                Consultation Details
              </h3>
              <div className="space-y-2">
                {[
                  { icon: Stethoscope, label: "Doctor", value: invoice.doctorName },
                  { icon: Building2, label: "Department", value: invoice.department },
                  { icon: MapPin, label: "Branch", value: invoice.branch },
                  ...(invoice.consultationDisplayId
                    ? [{ icon: FileText, label: "Consultation", value: invoice.consultationDisplayId }]
                    : []),
                ].map((item) => (
                  <div key={item.label} className="flex items-start gap-2 p-2 rounded bg-gray-50 dark:bg-zinc-900">
                    <item.icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            {/* Payment Info */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                Payment Details
              </h3>
              {invoice.paymentMethod ? (
                <div className="space-y-2">
                  {[
                    { icon: CreditCard, label: "Method", value: invoice.paymentMethod },
                    ...(invoice.paymentDate
                      ? [{ icon: Calendar, label: "Paid On", value: formatDate(invoice.paymentDate) }]
                      : []),
                    ...(invoice.transactionId
                      ? [{ icon: Hash, label: "Transaction ID", value: invoice.transactionId }]
                      : []),
                  ].map((item) => (
                    <div key={item.label} className="flex items-start gap-2 p-2 rounded bg-gray-50 dark:bg-zinc-900">
                      <item.icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                        <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 text-center">
                  <p className="text-xs text-gray-400 dark:text-zinc-500">No payment recorded</p>
                </div>
              )}
            </Card>

            {/* Dates */}
            <Card className="p-4 border-gray-200 dark:border-zinc-800">
              <h3 className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                Dates
              </h3>
              <div className="space-y-2">
                {[
                  { label: "Invoice Date", value: formatDate(invoice.date) },
                  { label: "Due Date", value: formatDate(invoice.dueDate), highlight: invoice.status === "Overdue" },
                  { label: "Created", value: formatDate(invoice.createdAt) },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between p-2 rounded bg-gray-50 dark:bg-zinc-900">
                    <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</span>
                    <span
                      className="text-xs"
                      style={{
                        fontWeight: 500,
                        color: item.highlight ? "#ef4444" : undefined,
                      }}
                    >
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Meta */}
            <div className="flex items-center justify-between px-1">
              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">Created by</span>
              <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>
                {invoice.createdBy}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Record Payment Dialog */}
      <Dialog open={isPaymentDialogOpen} onOpenChange={setIsPaymentDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IndianRupee className="w-5 h-5 text-white" />
              Record Payment
            </DialogTitle>
            <DialogDescription>
              Invoice <span style={{ fontWeight: 600 }}>{invoice.invoiceNumber}</span> for{" "}
              <span style={{ fontWeight: 600 }}>{invoice.patientName}</span>
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-gray-500 dark:text-zinc-400">Total</span>
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatCurrency(invoice.total)}</span>
              </div>
              {invoice.amountPaid > 0 && (
                <div className="flex justify-between text-xs">
                  <span className="text-gray-500 dark:text-zinc-400">Already Paid</span>
                  <span style={{ color: "#10b981" }}>{formatCurrency(invoice.amountPaid)}</span>
                </div>
              )}
              <div className="flex justify-between text-xs pt-1.5 border-t border-gray-200 dark:border-zinc-800">
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>Amount Due</span>
                <span style={{ fontWeight: 600, color: "#f59e0b" }}>{formatCurrency(invoice.amountDue)}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Payment Amount</Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">{"\u20B9"}</span>
                <Input
                  type="number"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="pl-8 text-sm"
                  placeholder="0.00"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Payment Method</Label>
              <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                <SelectTrigger className="text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="UPI">UPI</SelectItem>
                  <SelectItem value="Card">Credit/Debit Card</SelectItem>
                  <SelectItem value="Cash">Cash</SelectItem>
                  <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                  <SelectItem value="Insurance">Insurance</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsPaymentDialogOpen(false)}>Cancel</Button>
            <Button
              onClick={confirmPayment}
              disabled={isRecordingPayment}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              <CheckCircle className="w-4 h-4 mr-1.5" />
              {isRecordingPayment ? "Recording..." : "Confirm Payment"}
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
              <span style={{ fontWeight: 600 }}>{invoice.invoiceNumber}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-gray-500 dark:text-zinc-400">Refund Amount</span>
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {formatCurrency(invoice.refundAmount || 0)}
                </span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Processing Note</Label>
              <Textarea
                value={processRefundNotes}
                onChange={(e) => setProcessRefundNotes(e.target.value)}
                placeholder="Optional note for internal audit trail"
                rows={4}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setIsProcessRefundDialogOpen(false)}
              disabled={isProcessingRefund}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmProcessRefund}
              disabled={isProcessingRefund}
              className="bg-sky-600 hover:bg-sky-700 text-white"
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
              <span style={{ fontWeight: 600 }}>{invoice.invoiceNumber}</span>.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="p-3 rounded bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="text-gray-500 dark:text-zinc-400">Refund Amount</span>
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {formatCurrency(invoice.refundAmount || 0)}
                </span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Rejection Note</Label>
              <Textarea
                value={rejectRefundNotes}
                onChange={(e) => setRejectRefundNotes(e.target.value)}
                placeholder="Required internal reason for rejecting this refund"
                rows={4}
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => setIsRejectRefundDialogOpen(false)}
              disabled={isRejectingRefund}
            >
              Cancel
            </Button>
            <Button
              onClick={confirmRejectRefund}
              disabled={isRejectingRefund}
              className="bg-red-600 hover:bg-red-700 text-white"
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






