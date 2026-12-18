"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Receipt,
  Download,
  CheckCircle2,
  Clock,
  CreditCard,
  AlertCircle,
  Printer,
  Loader2,
} from "lucide-react";
import { motion } from "motion/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  buildPatientPortalRefundSummary,
  getPatientPortalInvoiceTone,
  isPatientPortalRefundState,
} from "@/components/tenant/features/patient-portal/patient-portal-invoice.helpers";
import {
  InvoicePaymentFlowError,
  launchRazorpayCheckout,
  runPatientInvoicePaymentFlow,
  type PaymentCheckState,
} from "@/components/tenant/features/clinic-frontend/booking-payment.helpers";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { formatCurrencyAmount } from "@/lib/currency-format";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PortalDesktopShell } from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import {
  checkPatientInvoicePayment,
  createPatientInvoicePaymentOrder,
  getPatientInvoicePdfUrl,
  verifyPatientInvoicePayment,
} from "@/services/patient-portal.service";

export function PatientInvoiceDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { portalData, loading, refresh } = usePatientPortalData();
  const { invoices, patient } = portalData;
  const [isPaying, setIsPaying] = useState(false);
  const [gatewayState, setGatewayState] = useState<PaymentCheckState | null>(
    null,
  );
  const [checking, setChecking] = useState(false);
  const [refreshedFor, setRefreshedFor] = useState<string | null>(null);
  const invoiceRouteId = String(id ?? "");
  const invoice = invoices.find((item) => item.id === id);
  const invoiceId = invoice?.id ?? null;
  const awaitingPayment =
    invoice?.status === "Pending" || invoice?.status === "Partial";

  /*
   * An invoice the clinic sent after the portal's data was read (opened from
   * its notification) is not in that data yet: read it again once before
   * saying the invoice does not exist (A197).
   */
  useEffect(() => {
    if (invoice || loading || refreshedFor === invoiceRouteId) {
      return;
    }
    setRefreshedFor(invoiceRouteId);
    void refresh();
    // refresh is rebuilt on every render of the provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoice, loading, refreshedFor, invoiceRouteId]);
  const stillLooking =
    !invoice && (loading || refreshedFor !== invoiceRouteId);

  /*
   * An unpaid invoice may already be paid at the gateway: the patient's tab
   * closed, or a UPI request was approved after the window was shut. Ask the
   * gateway (through our server) when it is opened, so the page never asks
   * for money that has already been taken.
   */
  const checkWithGateway = async (quiet: boolean) => {
    if (!invoiceId) {
      return;
    }
    setChecking(true);
    try {
      const state = await checkPatientInvoicePayment(invoiceId);
      setGatewayState(state);
      if (state === "paid") {
        await refresh();
        if (!quiet) {
          toast.success("Payment confirmed.");
        }
      } else if (!quiet) {
        toast.info(
          state === "processing"
            ? "Your bank is still confirming this payment."
            : "No payment has been received for this invoice yet.",
        );
      }
    } catch {
      if (!quiet) {
        toast.error("Could not check the payment right now.");
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (invoiceId && awaitingPayment) {
      void checkWithGateway(true);
    }
    // Once per invoice opened; the check refreshes the data it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoiceId]);

  if (stillLooking) {
    return (
      <PortalDesktopShell eyebrow="Invoice" desktopOnly={false}>
        <div className="rounded-[14px] border border-gray-200 bg-white px-4 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <Loader2 className="w-8 h-8 text-gray-300 mx-auto mb-3 animate-spin" />
          <p className="text-gray-500">Loading invoice…</p>
        </div>
      </PortalDesktopShell>
    );
  }

  if (!invoice) {
    return (
      <PortalDesktopShell eyebrow="Invoice" desktopOnly={false}>
        <div className="rounded-[14px] border border-gray-200 bg-white px-4 py-16 text-center dark:border-zinc-800 dark:bg-zinc-900">
          <AlertCircle className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">Invoice not found</p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => router.push(patientPortalRoutes.invoices)}
          >
            Go Back
          </Button>
        </div>
      </PortalDesktopShell>
    );
  }

  const isPaid = invoice.status === "Paid";
  const invoiceTone = getPatientPortalInvoiceTone(invoice.status);
  const refundSummary = buildPatientPortalRefundSummary({
    currency: invoice.currency,
    refundStatus: invoice.refundStatus,
    refundAmount: invoice.refundAmount,
    refundProcessedDate: invoice.refundProcessedDate,
    refundRequestedDate: invoice.refundRequestedDate,
    status: invoice.status,
  });
  const subtotal = invoice.items.reduce((sum, item) => sum + item.amount, 0);
  // A deposit taken at the clinic leaves less to pay than the invoice total;
  // the gateway is charged this balance, so the page shows it too.
  const amountDue = isPaid ? 0 : (invoice.amountDue ?? invoice.total);
  const hasPartPayment = !isPaid && (invoice.amountPaid ?? 0) > 0;
  const formatInvoiceAmount = (amount: number) =>
    formatCurrencyAmount(amount, invoice.currency);

  const handlePayInvoice = async () => {
    setIsPaying(true);
    try {
      await runPatientInvoicePaymentFlow({
        invoiceId: invoice.id,
        createPaymentOrder: (invoiceId) =>
          createPatientInvoicePaymentOrder(invoiceId),
        launchCheckout: (order) =>
          launchRazorpayCheckout({
            order,
            clinicName: invoice.clinicName || "Clinic",
            description: `${invoice.invoiceNo || "Invoice"} payment`,
            patientName: patient.name,
            patientEmail: patient.email,
            patientPhone: patient.phone,
          }),
        verifyPayment: async (invoiceId, payload) => {
          await verifyPatientInvoicePayment(invoiceId, payload);
        },
        checkPayment: checkPatientInvoicePayment,
      });
      await refresh();
      toast.success("Payment received successfully.");
    } catch (error) {
      if (error instanceof InvoicePaymentFlowError && error.processing) {
        setGatewayState("processing");
        toast.info(error.message, { duration: 12000 });
      } else {
        toast.error(
          error instanceof Error
            ? error.message
            : "Unable to complete the payment right now.",
        );
      }
    } finally {
      setIsPaying(false);
    }
  };

  const handleDownloadPdf = () => {
    window.open(getPatientInvoicePdfUrl(invoice.id, "attachment"), "_blank");
  };

  const handlePrintInvoice = () => {
    window.open(getPatientInvoicePdfUrl(invoice.id, "inline"), "_blank");
  };

  const formatInvoiceDate = (value: string | null | undefined) =>
    value
      ? new Date(value).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        })
      : "—";
  const facts: Array<{ label: string; value: string; sub?: string }> = [
    { label: "Billed to", value: patient.name, sub: patient.phone },
    { label: "Doctor", value: invoice.doctorName || "—" },
    { label: "Invoice date", value: formatInvoiceDate(invoice.date) },
    {
      label: isPaid ? "Paid on" : "Due date",
      value: formatInvoiceDate(
        isPaid ? (invoice.paidDate ?? invoice.dueDate) : invoice.dueDate,
      ),
    },
  ];
  const showPaymentMethod =
    (isPaid || isPatientPortalRefundState(invoice.status)) &&
    Boolean(invoice.paymentMethod);
  const smallButton =
    "inline-flex items-center gap-1 rounded-[20px] border border-gray-200 bg-white px-2.5 py-1 text-[0.6875rem] text-gray-600 transition-colors hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300";
  const label =
    "text-[0.625rem] uppercase tracking-[1.2px] text-gray-400 dark:text-zinc-500";

  /*
   * One compact card in the register style of Home: the invoice and its
   * actions on one row, the four facts in a strip, the lines as a tight table,
   * the totals to the right, and payment on a single footer row.
   */
  return (
    <PortalDesktopShell eyebrow="Invoice" desktopOnly={false}>
      <button
        className="mb-3 inline-flex items-center gap-1.5 text-[0.75rem] text-gray-500 transition-colors hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white"
        style={{ fontWeight: 500 }}
        onClick={() => router.push(patientPortalRoutes.invoices)}
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to invoices
      </button>

      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="overflow-hidden rounded-[14px] border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
      >
        {/* Invoice, status and actions */}
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-[18px] py-3.5 dark:border-zinc-800">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${invoiceTone.iconBg}`}
          >
            <Receipt className={`h-4 w-4 ${invoiceTone.iconText}`} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1
                className="text-[0.9375rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {invoice.invoiceNo}
              </h1>
              <Badge
                variant="outline"
                className={`rounded-[20px] px-2 py-0 text-[0.65625rem] ${invoiceTone.badge}`}
              >
                {isPaid || invoice.status === "Refunded" ? (
                  <CheckCircle2 className="mr-1 h-3 w-3" />
                ) : invoice.status === "Refund Pending" ? (
                  <AlertCircle className="mr-1 h-3 w-3" />
                ) : (
                  <Clock className="mr-1 h-3 w-3" />
                )}
                {invoice.status}
              </Badge>
            </div>
            <p className="mt-0.5 truncate text-[0.71875rem] text-gray-500 dark:text-zinc-400">
              {[invoice.clinicName, formatInvoiceDate(invoice.date)]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button className={smallButton} onClick={handleDownloadPdf}>
              <Download className="h-3 w-3" /> PDF
            </button>
            <button className={smallButton} onClick={handlePrintInvoice}>
              <Printer className="h-3 w-3" /> Print
            </button>
          </div>
        </div>

        {/* Facts strip */}
        <div className="grid grid-cols-2 gap-px border-b border-gray-100 bg-gray-100 sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-800">
          {facts.map((fact) => (
            <div
              key={fact.label}
              className="bg-[#fafbfc] px-[18px] py-2.5 dark:bg-zinc-900"
            >
              <p className={label} style={{ fontWeight: 600 }}>
                {fact.label}
              </p>
              <p
                className="mt-0.5 truncate text-[0.8125rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {fact.value}
              </p>
              {fact.sub ? (
                <p className="truncate text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  {fact.sub}
                </p>
              ) : null}
            </div>
          ))}
        </div>

        {/* Lines */}
        <div className="px-[18px] pt-3">
          <div
            className={`grid grid-cols-[24px_1fr_auto] gap-2 border-b border-gray-100 pb-1.5 dark:border-zinc-800 ${label}`}
            style={{ fontWeight: 600 }}
          >
            <span>#</span>
            <span>Item</span>
            <span className="text-right">Amount</span>
          </div>
          {invoice.items.map((item, index) => (
            <div
              key={index}
              className="grid grid-cols-[24px_1fr_auto] items-center gap-2 border-b border-dashed border-gray-200 py-2 text-[0.8125rem] last:border-b-0 dark:border-zinc-800"
            >
              <span className="text-[0.6875rem] tabular-nums text-gray-400">
                {index + 1}
              </span>
              <span className="min-w-0 truncate text-gray-700 dark:text-zinc-300">
                {item.description}
              </span>
              <span
                className="tabular-nums text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {formatInvoiceAmount(item.amount)}
              </span>
            </div>
          ))}
        </div>

        {/* Totals */}
        <div className="flex justify-end px-[18px] pb-3.5 pt-2">
          <div className="w-full space-y-1 border-t border-gray-200 pt-2.5 text-[0.75rem] sm:w-64 dark:border-zinc-700">
            <div className="flex justify-between text-gray-500 dark:text-zinc-400">
              <span>Subtotal</span>
              <span className="tabular-nums">
                {formatInvoiceAmount(subtotal)}
              </span>
            </div>
            {invoice.discount > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>Discount</span>
                <span className="tabular-nums">
                  -{formatInvoiceAmount(invoice.discount)}
                </span>
              </div>
            )}
            <div className="flex items-baseline justify-between pt-1">
              <span
                className="text-[0.8125rem] text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Total
              </span>
              <span
                className={`tabular-nums ${
                  hasPartPayment
                    ? "text-[0.8125rem] text-gray-900 dark:text-white"
                    : `text-[1.125rem] ${invoiceTone.amount}`
                }`}
                style={{ fontWeight: hasPartPayment ? 600 : 700 }}
              >
                {formatInvoiceAmount(invoice.total)}
              </span>
            </div>
            {hasPartPayment && (
              <>
                <div className="flex justify-between text-emerald-600">
                  <span>Paid</span>
                  <span className="tabular-nums">
                    -{formatInvoiceAmount(invoice.amountPaid ?? 0)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-t border-gray-200 pt-1.5 dark:border-zinc-700">
                  <span
                    className="text-[0.8125rem] text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Balance due
                  </span>
                  <span
                    className={`text-[1.125rem] tabular-nums ${invoiceTone.amount}`}
                    style={{ fontWeight: 700 }}
                  >
                    {formatInvoiceAmount(amountDue)}
                  </span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Payment */}
        {(showPaymentMethod || refundSummary || !isPaid) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-[#fafbfc] px-[18px] py-2.5 text-[0.75rem] dark:border-zinc-800 dark:bg-zinc-900">
            {showPaymentMethod && (
              <span className="inline-flex items-center gap-1.5 rounded-[20px] bg-emerald-50 px-2.5 py-1 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                <CreditCard className="h-3 w-3" />
                Paid via {invoice.paymentMethod}
              </span>
            )}
            {refundSummary && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-[20px] px-2.5 py-1 ${invoiceTone.iconBg} ${invoiceTone.iconText}`}
              >
                <AlertCircle className="h-3 w-3" />
                Refund Status: {refundSummary}
              </span>
            )}
            {!isPaid && gatewayState === "processing" && (
              <span className="inline-flex items-center gap-1.5 rounded-[20px] bg-amber-50 px-2.5 py-1 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                Bank confirming payment - please don&apos;t pay again
              </span>
            )}
            {!isPaid && gatewayState === "processing" && (
              <Button
                size="sm"
                variant="outline"
                className="ml-auto rounded-[20px]"
                onClick={() => void checkWithGateway(false)}
                disabled={checking}
              >
                {checking ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : null}
                Check again
              </Button>
            )}
            {!isPaid && gatewayState !== "processing" && (
              <Button
                size="sm"
                className="ml-auto rounded-[20px] bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                onClick={() => void handlePayInvoice()}
                disabled={isPaying || checking}
              >
                {isPaying ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                )}
                Pay {formatInvoiceAmount(amountDue)}
              </Button>
            )}
          </div>
        )}
      </motion.section>
    </PortalDesktopShell>
  );
}
