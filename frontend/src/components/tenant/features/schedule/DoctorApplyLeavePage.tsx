"use client";

 
// @ts-nocheck
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  Check,
  CalendarDays,
  FileText,
  Clock,
  AlertTriangle,
} from "lucide-react";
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
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { schedulesService } from "@/services/schedules.service";
import type { ScheduleDoctorMeta, ScheduleLeaveType } from "@/services/schedules.service";
import { toast } from "sonner";

const LEAVE_TYPES = [
  "Sick Leave",
  "Personal Leave",
  "Vacation",
  "Conference",
  "Emergency",
  "Other",
];

export function DoctorApplyLeavePage() {
  const params = useParams<{ id?: string }>();
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const isEdit = !!id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { user } = useAuth();

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [leaveType, setLeaveType] = useState("");
  const [reason, setReason] = useState("");
  const [notifyPatients, setNotifyPatients] = useState(true);
  const [coveringDoctor, setCoveringDoctor] = useState("");
  const [notes, setNotes] = useState("");
  const [coveringDoctors, setCoveringDoctors] = useState<ScheduleDoctorMeta[]>([]);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    schedulesService
      .getScheduleDoctors()
      .then((doctors) => {
        if (!mounted) return;
        setCoveringDoctors(doctors.filter((doctor) => doctor.id !== user?.id));
      })
      .catch(() => {
        if (!mounted) return;
        setCoveringDoctors([]);
        toast.error("Failed to load covering doctors");
      });

    return () => {
      mounted = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!isEdit || !id) return;
    let mounted = true;
    schedulesService
      .getScheduleLeaveById(id)
      .then((leave) => {
        if (!mounted) return;
        setStartDate(leave.startDate);
        setEndDate(leave.endDate);
        setLeaveType(leave.leaveType);
        setReason(leave.reason);
        setNotifyPatients(leave.notifyPatients);
        setCoveringDoctor(leave.coveringDoctor?.id ?? "");
        setNotes(leave.notes ?? "");
      })
      .catch((error) => {
        if (!mounted) return;
        const message =
          error instanceof Error ? error.message : "Failed to load leave";
        toast.error(message);
      });

    return () => {
      mounted = false;
    };
  }, [id, isEdit]);

  // Calculate days
  const dayCount =
    startDate && endDate
      ? Math.max(
          1,
          Math.ceil(
            (new Date(endDate + "T00:00:00").getTime() - new Date(startDate + "T00:00:00").getTime()) /
              (1000 * 60 * 60 * 24)
          ) + 1
        )
      : 0;

  const handleSave = () => {
    if (!user?.id) {
      toast.error("Doctor context is required");
      return;
    }
    if (!startDate || !endDate || !leaveType || !reason.trim()) {
      toast.error("Please fill required leave details");
      return;
    }

    const payload = {
      doctorId: user.id,
      startDate,
      endDate,
      leaveType: leaveType as ScheduleLeaveType,
      reason: reason.trim(),
      coveringDoctorId: coveringDoctor || null,
      notifyPatients,
      notes: notes.trim() || null,
    };

    setIsSaving(true);
    const request =
      isEdit && id
        ? schedulesService.updateScheduleLeave(id, payload)
        : schedulesService.createScheduleLeave(payload);

    request
      .then(() => {
        toast.success(isEdit ? "Leave updated" : "Leave submitted");
        navigateTo("/my-schedule/leaves");
      })
      .catch((error) => {
        const message =
          error instanceof Error ? error.message : "Failed to save leave";
        toast.error(message);
      })
      .finally(() => setIsSaving(false));
  };

  return (
    <>
      <PageHeader
        title={isEdit ? "Edit Leave" : "Apply Leave"}
        breadcrumbs={[
          { label: "My Schedule" },
          {
            label: "Leaves & Time Off",
            onClick: () => navigateTo("/my-schedule/leaves"),
          },
          { label: isEdit ? "Edit Leave" : "Apply Leave" },
        ]}
        actions={[
          {
            label: isEdit ? "Update Leave" : "Submit Leave",
            icon: Check,
            onClick: handleSave,
            variant: "primary",
            disabled: isSaving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Section 1: Leave Period */}
          <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <CalendarDays className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <h3 className="text-sm text-gray-900 dark:text-white">
                    Leave Period
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Select the date range for your leave. For a single day leave, set both dates to the same day.
                </p>
              </div>
              <div className="space-y-4 max-w-md">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                      Start Date <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        if (!endDate || e.target.value > endDate) {
                          setEndDate(e.target.value);
                        }
                      }}
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                      End Date <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="date"
                      value={endDate}
                      min={startDate}
                      onChange={(e) => setEndDate(e.target.value)}
                    />
                  </div>
                </div>
                {dayCount > 0 && (
                  <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                    <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                    <span className="text-xs text-gray-600 dark:text-zinc-400">
                      Duration: <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{dayCount} {dayCount === 1 ? "day" : "days"}</span>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Leave Details */}
          <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <h3 className="text-sm text-gray-900 dark:text-white">
                    Leave Details
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Specify the type and reason for your leave request.
                </p>
              </div>
              <div className="space-y-4 max-w-md">
                <div>
                  <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                    Leave Type <span className="text-red-500">*</span>
                  </Label>
                  <Select value={leaveType} onValueChange={setLeaveType}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select leave type..." />
                    </SelectTrigger>
                    <SelectContent>
                      {LEAVE_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {type}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                    Reason <span className="text-red-500">*</span>
                  </Label>
                  <Textarea
                    placeholder="Briefly describe the reason for leave..."
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    rows={3}
                  />
                </div>
                {leaveType === "Emergency" && (
                  <div className="flex items-start gap-2 px-3 py-2 bg-orange-50 dark:bg-orange-500/5 border border-orange-200 dark:border-orange-500/20 rounded-lg">
                    <AlertTriangle className="w-4 h-4 text-orange-500 mt-0.5 shrink-0" />
                    <p className="text-xs text-orange-700 dark:text-orange-300">
                      Emergency leaves are fast-tracked for approval. Affected patients will be notified immediately.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Coverage & Notifications */}
          <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <CalendarDays className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <h3 className="text-sm text-gray-900 dark:text-white">
                    Coverage & Notifications
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Optionally assign a covering doctor and choose whether to notify affected patients.
                </p>
              </div>
              <div className="space-y-4 max-w-md">
                <div>
                  <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                    Covering Doctor
                  </Label>
                  <Select value={coveringDoctor} onValueChange={setCoveringDoctor}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select covering doctor (optional)..." />
                    </SelectTrigger>
                    <SelectContent>
                      {coveringDoctors.map((doc) => (
                        <SelectItem key={doc.id} value={doc.id}>
                          <div className="flex items-center gap-2">
                            <span>{doc.fullName}</span>
                            <span className="text-xs text-gray-500 dark:text-zinc-500">
                              &middot; {doc.departmentName}
                            </span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                    Notify Patients
                  </Label>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setNotifyPatients(!notifyPatients)}
                      className={`relative w-9 h-5 rounded-full transition-colors ${
                        notifyPatients ? "" : "bg-gray-300 dark:bg-zinc-700"
                      }`}
                      style={notifyPatients ? { backgroundColor: "var(--brand-primary)" } : undefined}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform shadow-sm ${
                          notifyPatients ? "translate-x-4" : ""
                        }`}
                      />
                    </button>
                    <span className="text-xs text-gray-600 dark:text-zinc-400">
                      {notifyPatients
                        ? "Patients with booked appointments will be notified"
                        : "Patients will not be notified automatically"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Section 4: Additional Notes */}
          <div className="px-4 md:px-6 py-4">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <h3 className="text-sm text-gray-900 dark:text-white">
                    Additional Notes
                  </h3>
                </div>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Any additional notes or instructions for the admin or covering doctor.
                </p>
              </div>
              <div className="max-w-md">
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  Notes
                </Label>
                <Textarea
                  placeholder="Any additional notes... (optional)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Summary Card */}
        {startDate && leaveType && reason && (
          <div className="mt-4 border border-gray-200 dark:border-zinc-800 rounded-lg bg-gray-50 dark:bg-zinc-900 p-4">
            <p className="text-xs text-gray-500 dark:text-zinc-500 mb-3" style={{ fontWeight: 500 }}>
              Leave Summary
            </p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500 mb-0.5">Period</p>
                <p className="text-sm text-gray-900 dark:text-white">
                  {new Date(startDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  {startDate !== endDate && endDate && (
                    <> — {new Date(endDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</>
                  )}
                </p>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">{dayCount} {dayCount === 1 ? "day" : "days"}</p>
              </div>
              <div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500 mb-0.5">Type</p>
                <Badge className="text-[0.625rem] px-1.5 py-0">
                  {leaveType}
                </Badge>
              </div>
              <div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500 mb-0.5">Coverage</p>
                <p className="text-sm text-gray-900 dark:text-white">
                  {coveringDoctor
                    ? coveringDoctors.find((d) => d.id === coveringDoctor)?.fullName || "—"
                    : "Not assigned"}
                </p>
              </div>
              <div>
                <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500 mb-0.5">Patient Notification</p>
                <p className="text-sm text-gray-900 dark:text-white">
                  {notifyPatients ? "Enabled" : "Disabled"}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}






