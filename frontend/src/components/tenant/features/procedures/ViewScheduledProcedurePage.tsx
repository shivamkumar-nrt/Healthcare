"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Clock,
  FileText,
  MapPin,
  Package,
  Play,
  Save,
  Shield,
  Syringe,
  User,
  UserX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  procedureWorkflowService,
  type ProcedureScheduledCaseDetail,
  type ProcedureScheduledCaseStatusPayload,
} from "@/services/procedure-workflow.service";
import {
  appointmentsService,
  type PatientProcedureNote,
} from "@/services/appointments.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { ProcedureCaseDetailView } from "./ProcedureCaseDetailView";
import {
  getAllowedNextProcedureStatuses,
  isTerminalProcedureStatus,
} from "./procedure-calendar.helpers";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { displayRef } from "@/lib/display-ref";
import { confirmAction } from "@/components/ui/confirm-dialog";

type ProcedureConsentStatus = NonNullable<
  ProcedureScheduledCaseStatusPayload["consentStatus"]
>;

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Scheduled: { color: "var(--cal-status-scheduled)", bg: "color-mix(in srgb, var(--cal-status-scheduled) 12%, transparent)" },
  "Pre-Op": { color: "var(--cal-status-pre-op)", bg: "color-mix(in srgb, var(--cal-status-pre-op) 12%, transparent)" },
  Engaged: { color: "var(--cal-status-engaged)", bg: "color-mix(in srgb, var(--cal-status-engaged) 12%, transparent)" },
  "Checked Out": { color: "var(--cal-status-checked-out)", bg: "color-mix(in srgb, var(--cal-status-checked-out) 12%, transparent)" },
  Cancelled: { color: "var(--cal-status-cancelled)", bg: "color-mix(in srgb, var(--cal-status-cancelled) 12%, transparent)" },
  "Not Available": { color: "var(--cal-status-not-available)", bg: "color-mix(in srgb, var(--cal-status-not-available) 12%, transparent)" },
};

const STATUS_STEPS = ["Scheduled", "Pre-Op", "Engaged", "Checked Out"] as const;

/** The two ways a sitting ends without happening; neither is a step. */
const DROPPED_STATUSES = new Set(["Cancelled", "Not Available"]);

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

function initials(value: string) {
  return value
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDate(value: string) {
  if (!value) {
    return "N/A";
  }
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatCurrency(value: number) {
  return `\u20b9${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function ViewScheduledProcedurePage({
  id,
  layoutMode = "page",
  onClose,
}: {
  id: string;
  /**
   * `page` keeps the breadcrumb-and-pin bar the route needs; `modal` drops it,
   * because a dialog brings its own frame and its breadcrumbs would point at
   * screens the user has not left. The body is identical either way.
   */
  layoutMode?: "page" | "modal";
  onClose?: () => void;
}) {
  const isModal = layoutMode === "modal";
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canChangeStatus = can("procedure.workflow", "status");
  // Check Out saves the actual usage (update) before changing the status.
  const canSaveUsage = can("procedure.workflow", "update");
  const [item, setItem] = useState<ProcedureScheduledCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [procedureNotes, setProcedureNotes] = useState<PatientProcedureNote[]>(
    [],
  );

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setItem(await procedureWorkflowService.getScheduledCaseById(id));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load scheduled case",
      );
      // In a dialog there is nowhere to navigate to — the calendar is still
      // behind it — so closing is what "go back" means.
      if (isModal) {
        onClose?.();
      } else {
        navigateTo("/procedures/scheduled", { replace: true });
      }
    } finally {
      setLoading(false);
    }
  }, [id, navigateTo]);

  useEffect(() => {
    void load();
  }, [load]);

  // The doctor's free-text procedure notes/instructions for this patient — read
  // from the consultation prescriptions so the Therapy team sees the doctor's
  // intent while working the scheduled case.
  const patientId = item?.patientId;
  useEffect(() => {
    if (!patientId) {
      return;
    }

    let active = true;
    void appointmentsService
      .getProcedureNotesForPatient(patientId)
      .then((notes) => {
        if (active) {
          setProcedureNotes(notes);
        }
      })
      .catch(() => {
        if (active) {
          setProcedureNotes([]);
        }
      });

    return () => {
      active = false;
    };
  }, [patientId]);

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!item) {
    return null;
  }

  /*
   * A finished sitting has nothing left to drive - no status to advance, no
   * consent to change - and what matters about it is what the procedure
   * record documents. It opens the read-only account the Procedure Log shows,
   * so a deep link and the log agree on what a performed sitting looks like.
   */
  if (isTerminalProcedureStatus(item.status)) {
    return (
      <>
        {isModal ? null : (
          <PageHeader
            title="Procedure Details"
            breadcrumbs={[
              {
                label: "Procedures",
                onClick: () => navigateTo("/procedures/catalog"),
              },
              {
                label: "Procedure Log",
                onClick: () => navigateTo("/procedures/log"),
              },
              { label: item.procedureName },
            ]}
            layout="breadcrumb-left"
            isPinned={isHeaderPinned}
            onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
          />
        )}
        <ProcedureCaseDetailView scheduledCaseId={item.id} onClose={onClose} />
      </>
    );
  }

  const style = STATUS_COLORS[item.status] ?? STATUS_COLORS.Scheduled;
  const currentStepIndex =
    DROPPED_STATUSES.has(item.status)
      ? -1
      : STATUS_STEPS.indexOf(item.status as (typeof STATUS_STEPS)[number]);
  const canStartProcedure =
    item.consentStatus === "Signed" || item.consentStatus === "Waived";

  const updateStatus = async (status: typeof item.status) => {
    if (status === "Engaged" && !canStartProcedure) {
      toast.error("Consent must be signed or waived before starting procedure");
      return;
    }
    if (status === "Cancelled") {
      const confirmed = await confirmAction({
        title: `Cancel ${item.procedureName}?`,
        description: `The procedure for ${item.patientName} is cancelled and its room and staff slots are freed. This cannot be undone.`,
        confirmLabel: "Cancel procedure",
        cancelLabel: "Keep procedure",
      });
      if (!confirmed) return;
    }
    try {
      setUpdating(true);
      await procedureWorkflowService.updateScheduledCaseStatus(id, {
        status,
        consentStatus: item.consentStatus as ProcedureConsentStatus,
      });
      await load();
    } finally {
      setUpdating(false);
    }
  };

  const updateConsentStatus = async (consentStatus: ProcedureConsentStatus) => {
    try {
      setUpdating(true);
      await procedureWorkflowService.updateScheduledCaseStatus(id, {
        status: item.status,
        consentStatus,
      });
      await load();
    } finally {
      setUpdating(false);
    }
  };

  const completeWithPlannedUsage = async () => {
    try {
      setUpdating(true);
      await procedureWorkflowService.saveScheduledCaseUsage(id, {
        actualConsumables: item.plannedConsumables.map((entry) => ({
          consumableId: entry.consumableId,
          name: entry.name,
          category: entry.category,
          plannedQty: entry.quantity,
          actualQty: entry.quantity,
          unit: entry.unit,
          unitCost: entry.unitCost,
          status: "Used",
          notes: entry.notes,
        })),
      });
      await procedureWorkflowService.updateScheduledCaseStatus(id, {
        status: "Checked Out",
        consentStatus: item.consentStatus as ProcedureConsentStatus,
      });
      toast.success("Actual usage saved and patient checked out");
      await load();
    } finally {
      setUpdating(false);
    }
  };

  // Scheduled → Pre-Op | Engaged | Cancelled | Not Available;
  // Pre-Op → Engaged | Cancelled | Not Available; Engaged → Checked Out.
  const allowedNext: ReturnType<typeof getAllowedNextProcedureStatuses> =
    canChangeStatus ? getAllowedNextProcedureStatuses(item.status) : [];
  const actions = [
    ...(allowedNext.includes("Pre-Op")
      ? [
          {
            label: "Mark Pre-Op",
            icon: Clock,
            onClick: () => void updateStatus("Pre-Op"),
            variant: "primary" as const,
            disabled: updating,
          },
        ]
      : []),
    ...(allowedNext.includes("Engaged")
      ? [
          {
            label: "Start (Engaged)",
            icon: Play,
            onClick: () => void updateStatus("Engaged"),
            variant: "primary" as const,
            disabled: updating || !canStartProcedure,
          },
        ]
      : []),
    ...(allowedNext.includes("Checked Out") && canSaveUsage
      ? [
          {
            label: "Check Out",
            icon: Save,
            onClick: () => void completeWithPlannedUsage(),
            variant: "primary" as const,
            disabled: updating,
          },
        ]
      : []),
    ...(allowedNext.includes("Not Available")
      ? [
          {
            label: "Not Available",
            icon: UserX,
            onClick: () => void updateStatus("Not Available"),
            variant: "outline" as const,
            disabled: updating,
          },
        ]
      : []),
    ...(allowedNext.includes("Cancelled")
      ? [
          {
            label: "Cancel",
            icon: XCircle,
            onClick: () => void updateStatus("Cancelled"),
            variant: "outline" as const,
            disabled: updating,
          },
        ]
      : []),
  ];

  const displayCode = displayRef(item.procedureCode);
  const procedureCategory = toText(item.procedureCategory);
  const estimatedDurationMinutes = Number(item.estimatedDurationMinutes || 0);
  const activeConsumables =
    item.actualConsumables.length > 0
      ? item.actualConsumables
      : item.plannedConsumables;
  const totalMaterialCost = activeConsumables.reduce((sum, entry) => {
    const quantity = "actualQty" in entry ? entry.actualQty : entry.quantity;
    return sum + Number(quantity || 0) * Number(entry.unitCost || 0);
  }, 0);
  const consentColor =
    item.consentStatus === "Signed" || item.consentStatus === "Waived"
      ? "#10b981"
      : "#f59e0b";

  return (
    <>
      {isModal ? null : (
      <PageHeader
        title="Procedure Details"
        breadcrumbs={[
          {
            label: "Procedures",
            onClick: () => navigateTo("/procedures/catalog"),
          },
          {
            label: "Scheduled",
            onClick: () => navigateTo("/procedures/scheduled"),
          },
          { label: displayCode ?? "Details" },
        ]}
        actions={actions}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      )}

      {/* The header bar carries the actions on the route; in a dialog they move
          into the body so they are not lost with the bar. The right padding is
          for the dialog's own close button, which is painted over that corner —
          without it the last action sits half underneath. */}
      {isModal && actions.length > 0 ? (
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-gray-200 py-2 pl-4 pr-12 dark:border-zinc-800">
          {actions.map((action) => (
            <Button
              key={action.label}
              size="sm"
              variant={action.variant === "primary" ? "default" : "outline"}
              disabled={action.disabled}
              onClick={action.onClick}
              className="h-7 gap-1.5 text-xs"
            >
              {action.icon ? <action.icon className="h-3.5 w-3.5" /> : null}
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="px-4 pb-6 space-y-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-16 h-16">
                <AvatarFallback
                  className="text-white text-lg"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <Syringe className="w-7 h-7" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-1">
                  <h2 className="text-lg font-bold text-gray-900 dark:text-white">
                    {item.procedureName}
                  </h2>
                  <Badge
                    variant="outline"
                    className="text-[0.6875rem] border-0 px-2 w-fit"
                    style={{
                      backgroundColor: style.bg,
                      color: style.color,
                      fontWeight: 600,
                    }}
                  >
                    {item.status}
                  </Badge>
                </div>
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  {[displayCode, procedureCategory, item.departmentName]
                    .filter(Boolean)
                    .join(" - ")}
                </p>
              </div>
            </div>
          </div>

          {!DROPPED_STATUSES.has(item.status) && (
            <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
              <div className="flex items-center justify-between">
                {STATUS_STEPS.map((step, index) => {
                  const isCompleted = index < currentStepIndex;
                  const isCurrent = index === currentStepIndex;
                  const stepStyle = STATUS_COLORS[step];
                  const stepColor = isCompleted
                    ? "#10b981"
                    : isCurrent
                      ? stepStyle.color
                      : "#d1d5db";
                  return (
                    <div key={step} className="flex items-center flex-1">
                      <div className="flex flex-col items-center">
                        <div
                          className="w-7 h-7 rounded-full flex items-center justify-center border-2"
                          style={{
                            borderColor: stepColor,
                            backgroundColor: isCompleted
                              ? stepColor
                              : isCurrent
                                ? stepStyle.bg
                                : "transparent",
                          }}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-4 h-4 text-white" />
                          ) : (
                            <Circle
                              className="w-3 h-3"
                              style={{
                                color: stepColor,
                                fill: isCurrent ? stepColor : "transparent",
                              }}
                            />
                          )}
                        </div>
                        <span
                          className="text-[0.5625rem] mt-1 uppercase tracking-wider whitespace-nowrap"
                          style={{
                            fontWeight: isCurrent ? 600 : 500,
                            color:
                              index > currentStepIndex ? "#9ca3af" : stepColor,
                          }}
                        >
                          {step}
                        </span>
                      </div>
                      {index < STATUS_STEPS.length - 1 && (
                        <div
                          className="flex-1 h-0.5 mx-1"
                          style={{
                            backgroundColor: isCompleted
                              ? "#10b981"
                              : "#e5e7eb",
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            <div className="bg-white dark:bg-black p-4 md:p-6">
              <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-3 font-semibold">
                Patient
              </h4>
              <div className="flex items-center gap-3">
                <Avatar className="w-10 h-10">
                  <AvatarFallback className="text-xs bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300">
                    {initials(item.patientName)}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white font-medium">
                    {item.patientName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {item.patientNumber || "N/A"}
                  </p>
                </div>
              </div>
            </div>
            <div className="bg-white dark:bg-black p-4 md:p-6">
              <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500 mb-3 font-semibold">
                Doctor
              </h4>
              <div className="flex items-center gap-3">
                <Avatar className="w-10 h-10">
                  <AvatarFallback
                    className="text-xs text-white"
                    style={{ backgroundColor: "var(--brand-primary)" }}
                  >
                    {initials(item.doctorName.replace(/^Dr\.?\s+/i, ""))}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="text-sm text-gray-900 dark:text-white font-medium">
                    {item.doctorName}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {item.departmentName || "N/A"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {procedureNotes.length > 0 ? (
            <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 md:p-6">
              <div className="mb-3 flex items-center gap-2">
                <FileText className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" />
                <h4 className="text-[0.625rem] font-semibold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  {"Doctor's Procedure Notes"}
                </h4>
              </div>
              <div className="space-y-2">
                {procedureNotes.map((note) => (
                  <div
                    key={note.appointmentId}
                    className="rounded-md border border-gray-200 p-3 dark:border-zinc-800"
                  >
                    <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                      {note.consultationDate
                        ? `${formatDate(note.consultationDate)} · `
                        : ""}
                      {note.doctorName}
                    </p>
                    {note.plannedProcedures.length > 0 ? (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {note.plannedProcedures.map((procedure) => (
                          <Badge
                            key={procedure}
                            variant="outline"
                            className="px-1.5 py-0 text-[0.625rem]"
                          >
                            {procedure}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    {note.procedureInstructions?.trim() ? (
                      <p className="mt-1.5 whitespace-pre-wrap text-xs text-gray-600 dark:text-zinc-300">
                        {note.procedureInstructions}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Date", value: formatDate(item.scheduledDate) },
              { label: "Time", value: toText(item.scheduledTime) },
              { label: "OT / Room", value: toText(item.roomLabel) || "N/A" },
              {
                label: "Est. Duration",
                value: estimatedDurationMinutes
                  ? `${estimatedDurationMinutes} min`
                  : "N/A",
              },
            ].map((entry) => (
              <div
                key={entry.label}
                className="bg-white dark:bg-black p-4 text-center"
              >
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1 font-semibold">
                  {entry.label}
                </p>
                <p className="text-sm text-gray-900 dark:text-white font-semibold">
                  {entry.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1 font-semibold">
                Clinical Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Anesthesia, consent, and billing.
              </p>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                <Shield className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    Anesthesia
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-medium">
                    {item.anesthesiaType || "None"}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                <User className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    Anesthesiologist
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-medium">
                    {toText(item.anesthesiologist) || "N/A"}
                  </p>
                </div>
              </div>
              <div
                id="consent"
                className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-500/20 dark:bg-amber-500/5"
              >
                <FileText className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    Update Consent Status
                  </p>
                  <Select
                    value={item.consentStatus}
                    onValueChange={(value) =>
                      void updateConsentStatus(value as ProcedureConsentStatus)
                    }
                    disabled={
                      updating ||
                      !canChangeStatus ||
                      isTerminalProcedureStatus(item.status)
                    }
                  >
                    <SelectTrigger
                      className="mt-1 h-8 bg-white px-2 text-xs font-semibold shadow-none dark:bg-zinc-950"
                      style={{ color: consentColor }}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Pending">Pending</SelectItem>
                      <SelectItem value="Signed">Signed</SelectItem>
                      <SelectItem value="Waived">Waived</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="mt-1 text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    Signed or Waived is required before Start Procedure.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                <MapPin className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    Branch
                  </p>
                  <p className="text-xs text-gray-900 dark:text-white font-medium">
                    {item.branchName || "N/A"}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1 font-semibold">
                Pre-Op Checklist
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {item.plannedEquipment.length}/{item.plannedEquipment.length} configured.
              </p>
              <div className="w-full bg-gray-200 dark:bg-zinc-800 rounded-full h-1.5 mt-2">
                <div
                  className="h-1.5 rounded-full transition-all"
                  style={{
                    width: item.plannedEquipment.length > 0 ? "100%" : "0%",
                    backgroundColor:
                      item.plannedEquipment.length > 0 ? "#10b981" : "var(--brand-primary)",
                  }}
                />
              </div>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {item.plannedEquipment.length > 0 ? (
                item.plannedEquipment.map((entry, index) => (
                  <div
                    key={`${entry.label}-${index}`}
                    className="flex items-start gap-2.5 px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0"
                  >
                    <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs text-gray-900 dark:text-white font-medium">
                        {entry.label}
                      </p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                        Qty {entry.quantity}
                        {entry.notes ? ` - ${entry.notes}` : ""}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <div className="px-3 py-2.5 text-xs text-gray-500 dark:text-zinc-400">
                  No checklist items configured
                </div>
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1 font-semibold">
                <Package className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5" />
                Materials & Consumables
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                {activeConsumables.length} items
              </p>
            </div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              {activeConsumables.length > 0 ? (
                <>
                  <div className="grid grid-cols-[1fr_90px_70px_80px] gap-0 bg-gray-50 dark:bg-zinc-900 text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider">
                    <div className="px-3 py-2">Item</div>
                    <div className="px-3 py-2">Category</div>
                    <div className="px-3 py-2 text-right">Qty</div>
                    <div className="px-3 py-2 text-right">Cost</div>
                  </div>
                  {activeConsumables.map((entry, index) => {
                    const quantity =
                      "actualQty" in entry ? entry.actualQty : entry.quantity;
                    return (
                      <div
                        key={`${entry.name}-${index}`}
                        className="grid grid-cols-[1fr_90px_70px_80px] gap-0 border-t border-gray-100 dark:border-zinc-800/50"
                      >
                        <div className="px-3 py-2.5">
                          <p className="text-xs text-gray-900 dark:text-white font-medium">
                            {entry.name}
                          </p>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                            {entry.unit}
                          </p>
                        </div>
                        <div className="px-3 py-2.5">
                          <Badge
                            variant="outline"
                            className="text-[0.625rem] border-0 px-1.5"
                            style={{
                              backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
                              color: "var(--brand-primary)",
                            }}
                          >
                            {entry.category}
                          </Badge>
                        </div>
                        <div className="px-3 py-2.5 text-right">
                          <span className="text-xs text-gray-500 dark:text-zinc-400">
                            {quantity}
                          </span>
                        </div>
                        <div className="px-3 py-2.5 text-right">
                          <span className="text-xs text-gray-900 dark:text-white font-medium">
                            {formatCurrency(
                              Number(quantity || 0) *
                                Number(entry.unitCost || 0),
                            )}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="grid grid-cols-[1fr_80px] gap-0 border-t border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                    <div className="px-3 py-2.5">
                      <span className="text-xs text-gray-600 dark:text-zinc-400 font-semibold">
                        Estimated Materials Cost
                      </span>
                    </div>
                    <div className="px-3 py-2.5 text-right">
                      <span
                        className="text-xs font-bold"
                        style={{ color: "var(--brand-primary)" }}
                      >
                        {formatCurrency(totalMaterialCost)}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <div className="px-3 py-2.5 text-xs text-gray-500 dark:text-zinc-400">
                  No consumables assigned
                </div>
              )}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1 font-semibold">
                Billing
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Estimated procedure charge.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div
                  className="text-lg font-bold"
                  style={{ color: "var(--brand-primary)" }}
                >
                  {formatCurrency(Number(item.totalCost))}
                </div>
                <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider font-medium">
                  Total Cost
                </div>
              </div>
              <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                <div className="text-lg font-bold" style={{ color: consentColor }}>
                  {item.consentStatus}
                </div>
                <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider font-medium">
                  Consent
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="p-6 border-b border-gray-200 dark:border-zinc-800 text-sm font-semibold text-gray-900 dark:text-white">
            Assigned Equipment
          </div>
          <div className="p-6 space-y-3">
            {item.assignedEquipment.length > 0 ? (
              item.assignedEquipment.map((entry) => (
                <div
                  key={entry.equipmentId}
                  className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4"
                >
                  <div className="text-sm text-gray-900 dark:text-white font-medium">
                    {entry.name}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {entry.code}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No equipment assigned
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
