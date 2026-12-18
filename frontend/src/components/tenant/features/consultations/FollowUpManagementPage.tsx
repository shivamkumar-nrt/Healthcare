"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Search,
  CalendarClock,
  CheckCircle,
  XCircle,
  Calendar,
  Video,
  User,
  Eye,
  MessageCircle,
  CalendarCheck,
  Download,
  AlertTriangle,
  ArrowUpRight,
  RotateCcw,
  Ban,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { formatPatientAge } from "@/components/tenant/features/patients/patient-age";
import { normalizeAssetUrl } from "@/lib/asset-url";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { useAuth } from "@/contexts/AuthContext";
import {
  appointmentsService,
  type AppointmentFollowUpItem,
} from "@/services/appointments.service";
import { logPatientCommunication } from "@/services/patient-journey.service";
import { buildWhatsAppShareHref } from "@/lib/phone-format";
import { openBlankShareTab } from "@/lib/whatsapp-share";
import { toast } from "sonner";
import { ColumnDef, Table } from "@tanstack/react-table";

import {
  buildFollowUpWhatsAppMessage,
  buildFollowUpsCsv,
  filterFollowUps,
  getFollowUpConsultationDisplayId,
  getFollowUpPatientDisplayId,
  toFollowUpListItem,
  type FollowUpListItem,
} from "./follow-up-management.helpers";
import { getTodayIsoDate } from "@/lib/iso-date";
import { confirmAction } from "@/components/ui/confirm-dialog";

const rescheduleSchema = z.object({
  newDate: z.string().trim().min(1, "New date is required"),
});

type RescheduleFormValues = z.infer<typeof rescheduleSchema>;

const statusConfig: Record<
  FollowUpListItem["status"],
  { bg: string; text: string; icon: typeof CalendarClock }
> = {
  Scheduled: {
    bg: "bg-blue-500/10 border-blue-200 dark:border-blue-800",
    text: "text-blue-600 dark:text-blue-400",
    icon: CalendarClock,
  },
  Completed: {
    bg: "bg-green-500/10 border-green-200 dark:border-green-800",
    text: "text-green-600 dark:text-green-400",
    icon: CheckCircle,
  },
  Overdue: {
    bg: "bg-red-500/10 border-red-200 dark:border-red-800",
    text: "text-red-600 dark:text-red-400",
    icon: AlertTriangle,
  },
  Rescheduled: {
    bg: "bg-violet-500/10 border-violet-200 dark:border-violet-800",
    text: "text-violet-600 dark:text-violet-400",
    icon: RotateCcw,
  },
  Cancelled: {
    bg: "bg-gray-500/10 border-gray-200 dark:border-zinc-700",
    text: "text-gray-500 dark:text-zinc-400",
    icon: Ban,
  },
  "No-Show": {
    bg: "bg-amber-500/10 border-amber-200 dark:border-amber-800",
    text: "text-amber-600 dark:text-amber-400",
    icon: XCircle,
  },
};

function formatFollowUpOffset(daysUntil: number): string {
  if (daysUntil === 0) {
    return "Today";
  }
  if (daysUntil > 0) {
    return `In ${daysUntil} day${daysUntil > 1 ? "s" : ""}`;
  }

  const elapsedDays = Math.abs(daysUntil);
  return `${elapsedDays} day${elapsedDays > 1 ? "s" : ""} ago`;
}

function formatPatientMeta(followUp: FollowUpListItem): string {
  const age = formatPatientAge(followUp.patientAge, "NA", {
    dateOfBirth: followUp.patientDateOfBirth,
  });
  const genderInitial = followUp.patientGender?.charAt(0)?.toUpperCase() ?? "U";
  return `${getFollowUpPatientDisplayId(followUp)} · ${age}/${genderInitial}`;
}

function downloadFollowUpsCsv(followUps: FollowUpListItem[]) {
  const csv = buildFollowUpsCsv(followUps);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "follow-ups.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function mapRescheduleError(
  message: string,
  setError: ReturnType<typeof useForm<RescheduleFormValues>>["setError"],
) {
  if (message.toLowerCase().includes("date")) {
    setError("newDate", { type: "server", message });
    return;
  }

  setError("newDate", { type: "server", message });
}

export function FollowUpManagementPage() {
  // Reception may read the consultation behind a follow-up only with View EMR;
  // for a role without it the links into it are not offered.
  const { canViewConsultationRecord } = useClinicalRecordAccess();
  // Complete / reschedule / no-show / cancel all update the follow-up, which
  // the API allows to booking; the WhatsApp reminder is recorded
  // as a patient communication first, which is a call-centre permission.
  const { can } = useAuth();
  const canUpdateFollowUps = can("opd.appointment", "booking");
  const canSendWhatsAppReminder = can("call_center", "create");
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  // The server narrows the list to the header's branch; switching branch has
  // to load it again rather than keep showing the previous branch's rows.
  const activeBranchId = activeBranch?.id ?? null;
  const [followUps, setFollowUps] = useState<FollowUpListItem[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [doctorFilter, setDoctorFilter] = useState("all");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [, setTable] = useState<Table<FollowUpListItem> | null>(null);
  const [rescheduleDialog, setRescheduleDialog] = useState(false);
  const [reschedulingItem, setReschedulingItem] =
    useState<FollowUpListItem | null>(null);
  const [isReloading, setIsReloading] = useState(false);
  // Which row's reminder is mid-flight, so only that button shows as busy.
  const [whatsAppSendingId, setWhatsAppSendingId] = useState<string | null>(
    null,
  );

  const rescheduleForm = useForm<RescheduleFormValues>({
    resolver: zodResolver(rescheduleSchema),
    defaultValues: {
      newDate: "",
    },
  });

  const loadFollowUps = useCallback(async (showFailureToast = true) => {
    try {
      const data = await appointmentsService.getFollowUps();
      setFollowUps(data.map(toFollowUpListItem));
    } catch (error) {
      if (showFailureToast) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load follow-ups",
        );
      }
    }
    // activeBranchId is not read here: it travels as the request's branch
    // header, and is listed so a branch switch reloads the list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBranchId]);

  useEffect(() => {
    void loadFollowUps();
  }, [loadFollowUps]);

  const doctors = useMemo(
    () => [...new Set(followUps.map((followUp) => followUp.doctorName))].sort(),
    [followUps],
  );

  const filteredData = useMemo(
    () =>
      filterFollowUps(followUps, {
        searchQuery,
        statusFilter,
        doctorFilter,
        periodFilter,
      }),
    [doctorFilter, followUps, periodFilter, searchQuery, statusFilter],
  );

  const stats = useMemo(
    () => ({
      total: followUps.length,
      scheduled: followUps.filter((followUp) => followUp.status === "Scheduled")
        .length,
      overdue: followUps.filter((followUp) => followUp.status === "Overdue")
        .length,
      completed: followUps.filter((followUp) => followUp.status === "Completed")
        .length,
    }),
    [followUps],
  );

  const updateFollowUpInState = (nextItem: AppointmentFollowUpItem) => {
    setFollowUps((current) =>
      // Match on the follow-up's own id: a follow-up visit that was itself
      // consulted can share its appointment with a newer follow-up row.
      current.map((followUp) =>
        followUp.id === nextItem.id
          ? toFollowUpListItem(nextItem)
          : followUp,
      ),
    );
  };

  const handleStatusUpdate = async (
    followUp: FollowUpListItem,
    status: "completed" | "cancelled" | "no_show",
    successMessage: string,
  ) => {
    if (status !== "completed") {
      const isNoShow = status === "no_show";
      const confirmed = await confirmAction({
        title: isNoShow
          ? `Mark ${followUp.patientName} as No-Show?`
          : `Cancel the follow-up for ${followUp.patientName}?`,
        description: isNoShow
          ? "The follow-up is closed as missed."
          : "The follow-up visit is cancelled.",
        confirmLabel: isNoShow ? "Mark No-Show" : "Cancel follow-up",
        cancelLabel: "Go back",
      });
      if (!confirmed) return;
    }
    try {
      const updated = await appointmentsService.updateFollowUp(
        followUp.appointmentId,
        { status },
      );
      updateFollowUpInState(updated);
      toast.success(successMessage);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update follow-up",
      );
    }
  };

  /**
   * Sends the follow-up reminder over WhatsApp.
   *
   * The message is handed to WhatsApp on this staff member's own device rather
   * than dispatched from the server, because Meta's Cloud API refuses free-form
   * text outside a 24-hour customer-service window — and a reminder to a patient
   * who has not written in today is always outside it.
   *
   * Order matters here. The tab is opened first, synchronously, because a popup
   * opened after an `await` has lost the user gesture and is blocked. It is then
   * pointed at WhatsApp only once the message has been recorded — and recording
   * is where the server checks WhatsApp consent, so a patient who declined never
   * has a message composed to them. If recording is refused, the blank tab is
   * closed again.
   */
  const handleWhatsAppReminder = async (followUp: FollowUpListItem) => {
    const message = buildFollowUpWhatsAppMessage(followUp);
    const href = buildWhatsAppShareHref(followUp.patientPhone, message);
    if (!href) {
      toast.error("No usable WhatsApp number on file for this patient");
      return;
    }

    const shareTab = openBlankShareTab();
    setWhatsAppSendingId(followUp.id);
    try {
      await logPatientCommunication(followUp.patientId, {
        channel: "WHATSAPP",
        direction: "OUTBOUND",
        purpose: "CLINICAL",
        title: "Follow-up reminder",
        body: message,
        templateKey: "follow_up_reminder",
      });

      if (shareTab) {
        shareTab.location.href = href;
        toast.success("Recorded — press send in WhatsApp to deliver it");
      } else {
        // Recorded but nowhere to send from: say so rather than let the row
        // look like the reminder went out.
        toast.warning(
          "Recorded, but the browser blocked the WhatsApp tab — allow pop-ups for this site",
        );
      }
    } catch (error) {
      shareTab?.close();
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not record the reminder",
      );
    } finally {
      setWhatsAppSendingId(null);
    }
  };

  const handleReschedule = (followUp: FollowUpListItem) => {
    setReschedulingItem(followUp);
    rescheduleForm.reset({ newDate: followUp.followUpDate });
    setRescheduleDialog(true);
  };

  const confirmReschedule = rescheduleForm.handleSubmit(async (values) => {
    if (!reschedulingItem) {
      return;
    }

    try {
      const updated = await appointmentsService.updateFollowUp(
        reschedulingItem.appointmentId,
        { followUpDate: values.newDate },
      );
      updateFollowUpInState(updated);
      toast.success(
        `Follow-up rescheduled to ${new Date(values.newDate).toLocaleDateString(
          "en-IN",
          {
            day: "2-digit",
            month: "short",
            year: "numeric",
          },
        )}`,
      );
      setRescheduleDialog(false);
      setReschedulingItem(null);
      rescheduleForm.reset({ newDate: "" });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to reschedule follow-up";
      mapRescheduleError(message, rescheduleForm.setError);
      toast.error(message);
    }
  });

  const columns: ColumnDef<FollowUpListItem>[] = [
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => {
        const followUp = row.original;
        const initials = followUp.patientName
          .split(" ")
          .map((name) => name[0])
          .join("")
          .slice(0, 2);
        const avatarUrl = normalizeAssetUrl(followUp.patientAvatarUrl);
        return (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-8 w-8">
              {avatarUrl ? (
                <AvatarImage
                  src={avatarUrl}
                  alt={followUp.patientName}
                  className="object-cover"
                />
              ) : null}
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
              <p
                className="text-xs text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {followUp.patientName}
              </p>
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                {formatPatientMeta(followUp)}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "followUpDate",
      header: "Follow-up Date",
      cell: ({ row }) => {
        const followUp = row.original;
        return (
          <div>
            <p
              className="text-xs text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {new Date(followUp.followUpDate).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              {formatFollowUpOffset(followUp.daysUntil)}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "doctorName",
      header: "Doctor",
      cell: ({ row }) => (
        <div>
          <p
            className="text-xs text-gray-900 dark:text-white"
            style={{ fontWeight: 500 }}
          >
            {row.original.doctorName}
          </p>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            {row.original.department}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "consultationId",
      header: "Consultation",
      cell: ({ row }) =>
        canViewConsultationRecord ? (
          <button
            onClick={(event) => {
              event.stopPropagation();
              navigateTo(
                `/opd/consultations/${row.original.consultationId}/view`,
              );
            }}
            className="text-xs text-[var(--brand-primary)] hover:underline flex items-center gap-1"
          >
            {getFollowUpConsultationDisplayId(row.original)}
            <ArrowUpRight className="w-3 h-3" />
          </button>
        ) : (
          <span className="text-xs text-gray-600 dark:text-zinc-400">
            {getFollowUpConsultationDisplayId(row.original)}
          </span>
        ),
    },
    {
      accessorKey: "diagnosis",
      header: "Diagnosis",
      cell: ({ row }) => (
        <div className="max-w-[200px]">
          {row.original.diagnosis.length > 0 ? (
            <p className="text-xs text-gray-700 dark:text-zinc-300 truncate">
              {row.original.diagnosis[0]}
            </p>
          ) : (
            <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>
          )}
          {row.original.diagnosis.length > 1 && (
            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              +{row.original.diagnosis.length - 1} more
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "mode",
      header: "Mode",
      cell: ({ row }) => (
        <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
          {row.original.mode === "Video" ? (
            <Video className="w-3 h-3 mr-1" />
          ) : (
            <User className="w-3 h-3 mr-1" />
          )}
          {row.original.mode}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const config = statusConfig[row.original.status];
        const Icon = config.icon;
        return (
          <Badge
            variant="outline"
            className={`text-[0.625rem] px-1.5 py-0 gap-1 ${config.bg} ${config.text}`}
          >
            <Icon className="w-3 h-3" />
            {row.original.status}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "",
      // Widened for the WhatsApp reminder. Six 28px targets with 4px gaps need
      // 188px; 120 was already tight for five and would have wrapped the row.
      size: 190,
      cell: ({ row }) => {
        const followUp = row.original;
        const isActive =
          followUp.status === "Scheduled" ||
          followUp.status === "Overdue" ||
          followUp.status === "Rescheduled";
        return (
          <div className="flex items-center justify-end gap-1">
            {canViewConsultationRecord ? (
              <button
                onClick={(event) => {
                  event.stopPropagation();
                  navigateTo(
                    `/opd/consultations/${followUp.consultationId}/view`,
                  );
                }}
                className="w-7 h-7 rounded-md flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                title="View Consultation"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            ) : null}
            {isActive && (
              <>
                {/* WhatsApp reminder. Disabled rather than hidden when there is
                    no usable number, so the row does not silently lose an
                    action and leave the user wondering where it went. */}
                {canSendWhatsAppReminder ? (
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleWhatsAppReminder(followUp);
                  }}
                  disabled={
                    whatsAppSendingId === followUp.id ||
                    !buildWhatsAppShareHref(followUp.patientPhone)
                  }
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[#25D366] hover:text-[#1da851] hover:bg-[#25D366]/10 disabled:text-gray-300 dark:disabled:text-zinc-700 disabled:hover:bg-transparent transition-colors"
                  title={
                    buildWhatsAppShareHref(followUp.patientPhone)
                      ? `Send a WhatsApp reminder to ${followUp.patientName}`
                      : "No usable WhatsApp number on file"
                  }
                  aria-label={`Send a WhatsApp reminder to ${followUp.patientName}`}
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                </button>
                ) : null}
                {canUpdateFollowUps ? (
                <>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleStatusUpdate(
                      followUp,
                      "completed",
                      `Follow-up for ${followUp.patientName} marked completed`,
                    );
                  }}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-green-500 hover:text-green-600 hover:bg-green-50 dark:hover:bg-green-900/10 transition-colors"
                  title="Mark Completed"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    handleReschedule(followUp);
                  }}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-violet-500 hover:text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-900/10 transition-colors"
                  title="Reschedule"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleStatusUpdate(
                      followUp,
                      "no_show",
                      `Marked ${followUp.patientName} as No-Show`,
                    );
                  }}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-amber-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/10 transition-colors"
                  title="No-Show"
                >
                  <XCircle className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleStatusUpdate(
                      followUp,
                      "cancelled",
                      `Follow-up for ${followUp.patientName} cancelled`,
                    );
                  }}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/10 transition-colors"
                  title="Cancel"
                >
                  <Ban className="w-3.5 h-3.5" />
                </button>
                </>
                ) : null}
              </>
            )}
          </div>
        );
      },
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search patients, doctors, consultation IDs…"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Scheduled">Scheduled</SelectItem>
            <SelectItem value="Completed">Completed</SelectItem>
            <SelectItem value="Overdue">Overdue</SelectItem>
            <SelectItem value="Rescheduled">Rescheduled</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
            <SelectItem value="No-Show">No-Show</SelectItem>
          </SelectContent>
        </Select>
        <Select value={doctorFilter} onValueChange={setDoctorFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="Doctor" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Doctors</SelectItem>
            {doctors.map((doctor) => (
              <SelectItem key={doctor} value={doctor}>
                {doctor}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={periodFilter} onValueChange={setPeriodFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="Period" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Periods</SelectItem>
            <SelectItem value="overdue">Overdue</SelectItem>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="this-week">This Week</SelectItem>
            <SelectItem value="this-month">This Month</SelectItem>
            <SelectItem value="next-month">Next Month</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Follow-up Management"
        breadcrumbs={[
          { label: "OPD", onClick: () => navigateTo("/opd/dashboard") },
          { label: "Follow-ups" },
        ]}
        actions={[
          {
            label: "Export",
            icon: Download,
            onClick: () => {
              downloadFollowUpsCsv(filteredData);
              toast.success("Follow-up data exported successfully");
            },
            variant: "outline" as const,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={filterPanel}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadFollowUps();
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
      />

      <div className={`px-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <StatCard
            label="Total Follow-ups"
            value={stats.total}
            icon={CalendarClock}
            color="var(--brand-primary)"
          />
          <StatCard
            label="Scheduled"
            value={stats.scheduled}
            icon={Calendar}
            color="#3b82f6"
          />
          <StatCard
            label="Overdue"
            value={stats.overdue}
            icon={AlertTriangle}
            color="#ef4444"
          />
          <StatCard
            label="Completed"
            value={stats.completed}
            icon={CheckCircle}
            color="#22c55e"
          />
        </div>
      </div>

      <div className="px-4 pb-6">
        <DataTable
          columns={columns}
          data={filteredData}
          onTableReady={setTable}
          onRowClick={
            canViewConsultationRecord
              ? (row) =>
                  navigateTo(`/opd/consultations/${row.consultationId}/view`)
              : undefined
          }
          mobileCard={(followUp) => {
            const config = statusConfig[followUp.status];
            const StatusIcon = config.icon;
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={
                  canViewConsultationRecord
                    ? () =>
                        navigateTo(
                          `/opd/consultations/${followUp.consultationId}/view`,
                        )
                    : undefined
                }
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 500 }}
                    >
                      {followUp.patientName}
                    </p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                      {followUp.doctorName} · {followUp.department}
                    </p>
                  </div>
                  <div
                    className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[0.625rem] shrink-0 ${config.bg} ${config.text}`}
                    style={{ fontWeight: 500 }}
                  >
                    <StatusIcon className="w-3 h-3" />
                    {followUp.status}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <span>
                      {new Date(followUp.followUpDate).toLocaleDateString(
                        "en-IN",
                        {
                          day: "2-digit",
                          month: "short",
                        },
                      )}
                    </span>
                    <span>{followUp.mode}</span>
                    {followUp.diagnosis.length > 0 && (
                      <span className="truncate max-w-[120px]">
                        {followUp.diagnosis[0]}
                      </span>
                    )}
                  </div>
                  {followUp.daysUntil < 0 && followUp.status === "Overdue" && (
                    <span
                      className="text-[0.625rem] text-red-500"
                      style={{ fontWeight: 600 }}
                    >
                      {Math.abs(followUp.daysUntil)}d overdue
                    </span>
                  )}
                </div>
              </Card>
            );
          }}
        />
      </div>

      <Dialog open={rescheduleDialog} onOpenChange={setRescheduleDialog}>
        <DialogContent className="sm:max-w-md bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <DialogTitle>Reschedule Follow-up</DialogTitle>
            <DialogDescription>
              {reschedulingItem &&
                `Rescheduling follow-up for ${reschedulingItem.patientName}`}
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-3">
            <div>
              <Label className="text-xs text-gray-500 dark:text-zinc-400 mb-1.5 block">
                Current Date
              </Label>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {reschedulingItem &&
                  new Date(reschedulingItem.followUpDate).toLocaleDateString(
                    "en-IN",
                    {
                      day: "2-digit",
                      month: "long",
                      year: "numeric",
                    },
                  )}
              </p>
            </div>
            <div>
              <Label className="text-xs text-gray-500 dark:text-zinc-400 mb-1.5 block">
                New Date *
              </Label>
              <Input
                type="date"
                {...rescheduleForm.register("newDate")}
                min={getTodayIsoDate()}
                className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-700"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setRescheduleDialog(false)}
              className="border-gray-200 dark:border-zinc-700"
            >
              Cancel
            </Button>
            <Button
              onClick={() => void confirmReschedule()}
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "white",
              }}
              onMouseEnter={(event) => {
                event.currentTarget.style.backgroundColor =
                  "var(--brand-primary-hover)";
              }}
              onMouseLeave={(event) => {
                event.currentTarget.style.backgroundColor =
                  "var(--brand-primary)";
              }}
            >
              <CalendarCheck className="w-4 h-4 mr-1.5" />
              Confirm Reschedule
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
  icon: Icon,
  color,
}: {
  label: string;
  value: number;
  icon: typeof CalendarClock;
  color: string;
}) {
  return (
    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 p-3">
      <div className="flex items-center justify-between mb-2">
        <span
          className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
          style={{ fontWeight: 600 }}
        >
          {label}
        </span>
        <div
          className="w-7 h-7 rounded-md flex items-center justify-center"
          style={{ backgroundColor: `color-mix(in srgb, ${color} 8%, transparent)` }}
        >
          <Icon className="w-3.5 h-3.5" style={{ color }} />
        </div>
      </div>
      <p
        className="text-xl text-gray-900 dark:text-white"
        style={{ fontWeight: 700 }}
      >
        {value}
      </p>
    </div>
  );
}
