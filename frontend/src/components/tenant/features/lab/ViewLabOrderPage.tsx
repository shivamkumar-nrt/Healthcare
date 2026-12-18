"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react/no-unescaped-entities */
// @ts-nocheck
import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLabReportDialog } from "./ExternalLabReportDialog";
import { hasReportedResult } from "./lab-test-result.helpers";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { asLabFlag, LAB_FLAG_COLOR, LAB_FLAG_LETTER } from "./lab-flag";
import { OutsideReportResults } from "./OutsideReportResults";
import { CancelLabOrderDialog } from "./CancelLabOrderDialog";
import { MarkDeliveredDialog } from "./MarkDeliveredDialog";
import { useParams } from "next/navigation";
import {
  ArrowLeft, FlaskConical, TestTubes, Send, Ban, ClipboardCheck, Printer,
  AlertTriangle, CheckCircle, Clock, Package, User,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { LAB_SHIMMER_MIN_VISIBLE_MS, LabPageSkeleton } from "@/components/tenant/features/lab/LabPageSkeleton";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { labService, LabOrder, LabOrderStatus, LabOrderTimelineEntry } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";
import { displayRef } from "@/lib/display-ref";

function timelineEventLabel(entry: LabOrderTimelineEntry): string {
  switch (entry.eventType) {
    case "ResultsVerified":
      return "Results verified — report ready";
    case "ReportSent":
      return `Report sent${entry.recipientType ? ` to ${entry.recipientType}` : ""}${entry.channel ? ` via ${entry.channel}` : ""}`;
    case "ReportGenerated":
      return "Report generated";
    case "AiExtraction":
      return "AI extracted results from upload";
    case "StatusChange":
      return `Status changed${entry.status ? ` to ${entry.status}` : ""}`;
    default:
      return entry.eventType;
  }
}

const orderStatusConfig: Record<LabOrderStatus, { color: string; bg: string }> = {
  "Pending": { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  "Sample Collected": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Processing": { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  "Completed": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  "Report Ready": { color: "#0ea5e9", bg: "rgba(14,165,233,0.12)" },
  "Report Sent": { color: "#14b8a6", bg: "rgba(20,184,166,0.12)" },
  "Delivered": { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "Cancelled": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

const priorityConfig: Record<string, { color: string; bg: string }> = {
  "Routine": { color: "#6b7280", bg: "rgba(107,114,128,0.08)" },
  "Urgent": { color: "#f59e0b", bg: "rgba(245,158,11,0.1)" },
  "STAT": { color: "#ef4444", bg: "rgba(239,68,68,0.1)" },
};

const statusOrder: LabOrderStatus[] = ["Pending", "Sample Collected", "Processing", "Completed", "Report Ready", "Report Sent", "Delivered"];

export function ViewLabOrderPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  // The patient's record opens over this order, not in place of it.
  const { openPatientDetail } = usePatientDetailModal();
  const { can } = useAuth();
  // lab.controller.ts: order status is tenant:diagnostics.laboratory:orders,
  // sending the report is :results, the report PDF takes either.
  const canManageOrders = can("diagnostics.laboratory", "orders");
  const canSendReport = can("diagnostics.laboratory", "results");
  const canPrintReport = can("diagnostics.laboratory", ["orders", "results"]);
  // Reception imports the patient's outside lab report as well as the lab.
  const canImportExternal =
    can("diagnostics.laboratory", ["orders", "results"]) ||
    can("patient.registration", "documents");
  const [isExternalReportOpen, setIsExternalReportOpen] = useState(false);
  const [order, setOrder] = useState<LabOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendDialogOpen, setSendDialogOpen] = useState(false);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false);
  // Delivering asks for the lab's observations on the way.
  const [isDeliverOpen, setIsDeliverOpen] = useState(false);
  const [sendRecipients, setSendRecipients] = useState<
    ("patient" | "doctor")[]
  >(["patient", "doctor"]);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const loadOrder = async () => {
      if (typeof id !== "string") {
        setLoading(false);
        return;
      }
      const startedAt = Date.now();
      try {
        setLoading(true);
        setOrder(await labService.getOrderById(id));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load order");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void loadOrder();
  }, [id]);

  const formatDate = (d: string | null) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  if (loading) {
    return <LabPageSkeleton variant="detail" />;
  }

  if (!order) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <FlaskConical className="w-12 h-12 mx-auto text-gray-200 dark:text-zinc-700 mb-3" />
          <h2 className="text-xl text-gray-900 dark:text-white mb-2" style={{ fontWeight: 600 }}>Lab Order Not Found</h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">The lab order you're looking for doesn't exist.</p>
          <Button onClick={() => navigateTo("/lab/orders")}>
            <ArrowLeft className="w-4 h-4 mr-1.5" /> Back to Lab Orders
          </Button>
        </div>
      </div>
    );
  }

  const sCfg = orderStatusConfig[order.status];
  const pCfg = priorityConfig[order.priority];
  const hasResults = order.tests.some(hasReportedResult);
  const abnormalCount = order.tests.reduce((c, t) => c + (t.results?.filter((r) => r.flag !== "Normal").length || 0), 0);
  const criticalCount = order.tests.reduce((c, t) => c + (t.results?.filter((r) => r.flag === "Critical").length || 0), 0);

  const currentStepIdx = order.status === "Cancelled" ? -1 : statusOrder.indexOf(order.status);

  const updateStatus = async (status: LabOrderStatus, successMessage: string) => {
    try {
      const updated = await labService.updateOrderStatus(order.id, status);
      setOrder(updated);
      toast.success(successMessage);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update order");
    }
  };

  const toggleSendRecipient = (recipient: "patient" | "doctor") =>
    setSendRecipients((current) =>
      current.includes(recipient)
        ? current.filter((value) => value !== recipient)
        : [...current, recipient],
    );

  const handleSendReport = async () => {
    try {
      setSending(true);
      const updated = await labService.sendReport(order.id, sendRecipients);
      setOrder(updated);
      setSendDialogOpen(false);
      toast.success(`Report sent to ${sendRecipients.join(" & ")}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to send report");
    } finally {
      setSending(false);
    }
  };

  // Build actions
  const actions: any[] = [];
  if (canManageOrders && order.status === "Pending") {
    actions.push({ label: "Collect Sample", icon: TestTubes, onClick: () => updateStatus("Sample Collected", `Sample collected for ${order.id}`), variant: "primary" });
  }
  if (canManageOrders && order.status === "Sample Collected") {
    actions.push({ label: "Start Processing", icon: FlaskConical, onClick: () => updateStatus("Processing", `${order.id} processing started`), variant: "primary" });
  }
  if (canSendReport && ["Completed", "Report Ready", "Report Sent"].includes(order.status)) {
    actions.push({ label: order.status === "Report Sent" ? "Resend Report" : "Send Report", icon: Send, onClick: () => setSendDialogOpen(true), variant: "primary" });
  }
  if (canManageOrders && ["Report Ready", "Report Sent"].includes(order.status)) {
    actions.push({ label: "Mark Delivered", icon: Send, onClick: () => setIsDeliverOpen(true), variant: "outline" });
  }
  if (canPrintReport && ["Completed", "Report Ready", "Report Sent", "Delivered"].includes(order.status)) {
    actions.push({ label: "Print", icon: Printer, onClick: () => window.open(labService.getOrderReportPdfUrl(order.id), "_blank", "noopener,noreferrer"), variant: "outline" });
  }
  if (canImportExternal && ["Pending", "Sample Collected", "Processing"].includes(order.status)) {
    actions.push({ label: "Outside Lab Report", icon: Upload, onClick: () => setIsExternalReportOpen(true), variant: "outline" });
  }
  if (canManageOrders && ["Pending", "Sample Collected", "Processing"].includes(order.status)) {
    actions.push({ label: "Cancel", icon: Ban, onClick: () => setIsCancelConfirmOpen(true), variant: "outline" });
  }

  return (
    <>
      <CancelLabOrderDialog
        order={
          isCancelConfirmOpen
            ? { id: order.id, patientName: order.patientName }
            : null
        }
        onOpenChange={setIsCancelConfirmOpen}
        onConfirm={() => updateStatus("Cancelled", `${order.id} cancelled`)}
      />
      <MarkDeliveredDialog
        order={order}
        open={isDeliverOpen}
        onOpenChange={setIsDeliverOpen}
        onDelivered={setOrder}
      />
      {canImportExternal && (
        <ExternalLabReportDialog
          order={order}
          open={isExternalReportOpen}
          onClose={() => setIsExternalReportOpen(false)}
          onImported={setOrder}
        />
      )}
      <PageHeader
        title="Lab Order"

        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Orders", onClick: () => navigateTo("/lab/orders") },
          { label: order.id },
        ]}
        actions={actions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          {/* ═══════════ Profile Header ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback className="text-white text-xl" style={{ backgroundColor: "var(--brand-primary)" }}>
                  <FlaskConical className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{displayRef(order.id)}</h2>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className="text-xs border-0 px-2.5 py-0.5" style={{ backgroundColor: sCfg.bg, color: sCfg.color, fontWeight: 600 }}>
                      {order.status}
                    </Badge>
                    <Badge variant="outline" className="text-xs border-0 px-2.5 py-0.5" style={{ backgroundColor: pCfg.bg, color: pCfg.color, fontWeight: 600 }}>
                      {order.priority}
                    </Badge>
                    {order.tests.length > 1 && (
                      <Badge variant="outline" className="text-xs border-gray-200 dark:border-zinc-700">
                        {order.tests.length} tests
                      </Badge>
                    )}
                    {criticalCount > 0 && (
                      <Badge variant="outline" className="text-xs border-0" style={{ backgroundColor: "rgba(239,68,68,0.08)", color: "#ef4444", fontWeight: 500 }}>
                        <AlertTriangle className="w-3 h-3 mr-1" /> {criticalCount} Critical
                      </Badge>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  <button className="hover:underline" onClick={() => openPatientDetail(order.patientId, order.patientName)}>
                    {order.patientName}
                  </button>
                  <span className="text-gray-400 dark:text-zinc-500 mx-1">·</span>
                  {order.patientAge}y / {order.patientGender}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                  Ordered {formatDate(order.orderDate)} · By {order.doctorName}
                </p>
              </div>
              {/* Stats */}
              <div className="flex gap-3 shrink-0 flex-wrap">
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg" style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(order.totalAmount)}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Total</div>
                </div>
                <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                  <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{order.tests.length}</div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Tests</div>
                </div>
                {hasResults && (
                  <div className="text-center px-4 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="text-lg" style={{ fontWeight: 600, color: abnormalCount > 0 ? "#ef4444" : "#10b981" }}>{abnormalCount}</div>
                    <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Abnormal</div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ═══════════ Status Timeline ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Order Progress</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Track order status from placement to delivery.</p>
            </div>
            <div className="flex items-center gap-0 w-full">
              {statusOrder.map((step, idx) => {
                const isCompleted = order.status !== "Cancelled" && currentStepIdx >= idx;
                const isCurrent = order.status !== "Cancelled" && currentStepIdx === idx;
                const isCancelled = order.status === "Cancelled" && idx === 0;
                return (
                  <div key={step} className="flex items-center flex-1 last:flex-none">
                    <div className="flex flex-col items-center text-center">
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center"
                        style={{
                          backgroundColor: isCompleted ? "rgba(16,185,129,0.12)" : isCancelled ? "rgba(239,68,68,0.12)" : "rgba(107,114,128,0.08)",
                        }}
                      >
                        {isCompleted ? (
                          <CheckCircle className="w-4 h-4" style={{ color: "#10b981" }} />
                        ) : (
                          <Clock className="w-4 h-4" style={{ color: "#d1d5db" }} />
                        )}
                      </div>
                      <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-400 mt-1" style={{ fontWeight: isCurrent ? 600 : 500 }}>
                        {step === "Sample Collected" ? "Collected" : step}
                      </p>
                    </div>
                    {idx < statusOrder.length - 1 && (
                      <div className="flex-1 h-0.5 mx-1.5" style={{ backgroundColor: isCompleted && currentStepIdx > idx ? "#10b981" : "#e5e7eb" }} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* ═══════════ Activity ═══════════ */}
          {order.orderTimeline && order.orderTimeline.length > 0 && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Activity</h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Report verification and delivery history.</p>
              </div>
              <div className="space-y-3">
                {order.orderTimeline.map((entry) => (
                  <div key={entry.id} className="flex items-start gap-3">
                    <div className="mt-1 h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: "var(--brand-primary)" }} />
                    <div className="min-w-0">
                      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                        {timelineEventLabel(entry)}
                      </p>
                      {entry.detail && (
                        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">{entry.detail}</p>
                      )}
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                        {new Date(entry.timestamp).toLocaleString()}
                        {entry.performedBy ? ` · ${entry.performedBy}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ═══════════ Order Details ═══════════ */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Order Details</h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">Patient, doctor, sample, and billing info.</p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Patient</p>
                  <button
                    className="text-sm hover:underline"
                    style={{ fontWeight: 500, color: "var(--brand-primary)" }}
                    onClick={() => openPatientDetail(order.patientId, order.patientName)}
                  >
                    {order.patientName}
                  </button>
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">{order.patientId} · {order.patientAge}y · {order.patientGender}{order.patientPhone ? ` · ${order.patientPhone}` : ""}</p>
                </div>
                <Field label="Referring Doctor" value={order.doctorName} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Order Date" value={formatDate(order.orderDate)} />
                <Field label="Sample ID" value={order.sampleId || "Not collected"} />
                <Field label="Collected By" value={order.collectedBy || "—"} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <Field label="Sample Collected" value={formatDate(order.sampleCollectedDate)} />
                <Field label="Completed" value={formatDate(order.completedDate)} />
                <Field label="Delivered" value={formatDate(order.deliveredDate)} />
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Payment</p>
                  <Badge
                    variant="outline"
                    className="text-xs border-0"
                    style={{
                      backgroundColor: order.paymentStatus === "Paid" ? "rgba(16,185,129,0.1)" : "rgba(245,158,11,0.1)",
                      color: order.paymentStatus === "Paid" ? "#10b981" : "#f59e0b",
                      fontWeight: 500,
                    }}
                  >
                    {order.paymentStatus}
                  </Badge>
                </div>
                {order.discount > 0 && <Field label="Discount" value={formatCurrency(order.discount)} />}
                {order.consultationId && (
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">Consultation</p>
                    <Link
                      href={`/consultations/all-consultations/${order.consultationId}/view`}
                      className="text-sm hover:underline"
                      style={{ fontWeight: 500, color: "var(--brand-primary)" }}
                    >
                      View consultation
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ═══════════ Test Results ═══════════ */}
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="mb-4">
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Tests & Results ({order.tests.length})
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {hasResults ? "Test results with reference ranges and abnormal flagging." : "Tests ordered — results pending."}
              </p>
            </div>

            <div className="space-y-4">
              {order.tests.map((test, tIdx) => {
                const tsCfg = orderStatusConfig[test.status];
                const tAbnormal = test.results?.filter((r) => r.flag !== "Normal").length || 0;
                return (
                  <div key={tIdx} className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                    {/* Test Header */}
                    <div className="flex items-center justify-between px-4 py-3 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          className="text-sm text-gray-900 dark:text-white hover:underline truncate"
                          style={{ fontWeight: 600 }}
                          onClick={() => navigateTo(`/lab/tests/${test.testId}`)}
                        >
                          {test.testName}
                        </button>
                        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{test.shortName}</span>
                        {test.source === "EXTERNAL" && (
                          <span className="text-[0.625rem] text-violet-600 dark:text-violet-400 truncate" style={{ fontWeight: 500 }}>
                            Outside lab{test.externalLabName ? ` · ${test.externalLabName}` : ""}
                            {test.externalReportDate ? ` · ${test.externalReportDate}` : ""}
                            {test.externalReportUrl && (
                              <>
                                {" · "}
                                <a href={test.externalReportUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--brand-primary)] hover:underline">
                                  View report
                                </a>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm text-gray-600 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                          {test.source === "EXTERNAL" ? "Not billed" : formatCurrency(test.price)}
                        </span>
                        {tAbnormal > 0 && (
                          <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444", fontWeight: 600 }}>
                            {tAbnormal} abnormal
                          </Badge>
                        )}
                        <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: tsCfg.bg, color: tsCfg.color, fontWeight: 500 }}>
                          {test.status}
                        </Badge>
                      </div>
                    </div>

                    {/* Results Table */}
                    {test.results && test.results.length > 0 ? (
                      <>
                        <div className="grid grid-cols-[1fr_100px_80px_120px_80px] px-4 py-2 bg-gray-50/50 dark:bg-zinc-900/30 border-b border-gray-100 dark:border-zinc-800">
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Parameter</span>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Value</span>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Unit</span>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Ref Range</span>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>Flag</span>
                        </div>
                        <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                          {test.results.map((r, rIdx) => {
                            const flagColor = LAB_FLAG_COLOR[asLabFlag(r.flag)];
                            return (
                              <div
                                key={rIdx}
                                className="grid grid-cols-[1fr_100px_80px_120px_80px] px-4 py-2.5 items-center"
                                style={r.flag !== "Normal" ? { backgroundColor: `${flagColor}06` } : undefined}
                              >
                                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{r.paramName}</span>
                                <span
                                  className="text-sm text-right"
                                  style={{ fontWeight: 600, color: r.flag !== "Normal" ? flagColor : undefined }}
                                >
                                  {r.value}
                                </span>
                                <span className="text-xs text-gray-500 dark:text-zinc-400 text-center">{r.unit}</span>
                                <span className="text-xs text-gray-500 dark:text-zinc-400 text-right">{r.refRange}</span>
                                <div className="text-center">
                                  <Badge
                                    variant="outline"
                                    className="text-[0.625rem] border-0 px-1.5 py-0"
                                    style={{ backgroundColor: `${flagColor}15`, color: flagColor, fontWeight: 600 }}
                                  >
                                    {LAB_FLAG_LETTER[asLabFlag(r.flag)]}
                                  </Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : test.source === "EXTERNAL" && test.externalDocumentId ? (
                      // Done outside: its result is that lab's report, read
                      // into this table on request.
                      <OutsideReportResults
                        patientId={order.patientId}
                        documentId={test.externalDocumentId}
                        testName={test.testName}
                        shortName={test.shortName}
                      />
                    ) : (
                      <div className="px-4 py-6 text-center">
                        <Clock className="w-6 h-6 mx-auto text-gray-300 dark:text-zinc-600 mb-2" />
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {test.source === "EXTERNAL"
                            ? `Sent to ${test.externalLabName || "an outside lab"} — awaiting its report`
                            : "Results pending"}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Billing Totals */}
            <div className="mt-4 max-w-xs ml-auto space-y-1.5">
              <div className="flex justify-between text-xs px-1">
                <span className="text-gray-500 dark:text-zinc-400">Subtotal</span>
                <span className="text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{formatCurrency(order.subtotal)}</span>
              </div>
              {order.discount > 0 && (
                <div className="flex justify-between text-xs px-1">
                  <span className="text-gray-500 dark:text-zinc-400">Discount</span>
                  <span className="text-red-500" style={{ fontWeight: 500 }}>-{formatCurrency(order.discount)}</span>
                </div>
              )}
              <div className="flex justify-between items-center pt-2 mt-2 border-t-2 px-1" style={{ borderColor: "var(--brand-primary)" }}>
                <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>Total</span>
                <span className="text-lg" style={{ fontWeight: 800, color: "var(--brand-primary)" }}>{formatCurrency(order.totalAmount)}</span>
              </div>
            </div>
          </div>

          {/* ═══════════ Critical Alert ═══════════ */}
          {criticalCount > 0 && (
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <div
                className="flex items-start gap-3 p-3 rounded-lg"
                style={{ backgroundColor: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.15)" }}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "#ef4444" }} />
                <div>
                  <p className="text-sm" style={{ fontWeight: 600, color: "#ef4444" }}>Critical Values Detected</p>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                    {criticalCount} parameter{criticalCount !== 1 ? "s" : ""} with critical values. Notify the referring doctor immediately.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ═══════════ Notes ═══════════
              The doctor's Lab Instructions, and what the lab observed
              (27-10-2026). No Clinical Notes: the lab order no longer takes
              the consultation's notes. */}
          {(order.notes || order.labObservations) && (
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>Notes</h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">The doctor&apos;s instructions and the lab&apos;s observations.</p>
              </div>
              <div className="space-y-3">
                {order.notes && (
                  <div>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5" style={{ fontWeight: 600 }}>Lab Instructions</p>
                    <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
                      <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{order.notes}</p>
                    </div>
                  </div>
                )}
                {order.labObservations && (
                  <div>
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1.5" style={{ fontWeight: 600 }}>Lab Observations</p>
                    <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900/50 border border-gray-200 dark:border-zinc-800">
                      <p className="whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{order.labObservations}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <Dialog open={sendDialogOpen} onOpenChange={setSendDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send report</DialogTitle>
            <DialogDescription>
              Deliver the report{displayRef(order.id) ? ` for ${displayRef(order.id)}` : ""} to the patient and/or the ordering doctor. Channels (portal, email with the PDF attached, WhatsApp, SMS) follow your notification settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {(["patient", "doctor"] as const).map((recipient) => {
              const active = sendRecipients.includes(recipient);
              return (
                <button
                  key={recipient}
                  type="button"
                  onClick={() => toggleSendRecipient(recipient)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2.5 text-sm transition ${active ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 text-gray-900 dark:text-white" : "border-gray-200 text-gray-600 dark:border-zinc-800 dark:text-zinc-400"}`}
                >
                  <span>{recipient === "patient" ? "Patient" : "Ordering doctor"}</span>
                  <span className={`h-4 w-4 rounded-full border ${active ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]" : "border-gray-300 dark:border-zinc-700"}`} />
                </button>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSendDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleSendReport} disabled={sending || sendRecipients.length === 0}>
              {sending ? "Sending..." : "Send report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">{label}</p>
      <p className="text-sm text-black dark:text-white" style={{ fontWeight: 500 }}>{value}</p>
    </div>
  );
}





