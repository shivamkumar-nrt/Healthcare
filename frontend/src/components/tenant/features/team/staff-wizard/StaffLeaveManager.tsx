"use client";

import { useCallback, useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/components/ui/utils";
import { useAuth } from "@/contexts/AuthContext";
import {
  schedulesService,
  type ScheduleDoctorMeta,
  type ScheduleLeave,
} from "@/services/schedules.service";
import {
  STAFF_LEAVE_TYPES,
  emptyStaffLeaveForm,
  formatLeaveRange,
  leaveDayCount,
  sortLeavesNewestFirst,
  staffLeaveFormSchema,
  summariseLeaves,
  type StaffLeaveFormValues,
} from "../staff-leave.helpers";
import {
  Field,
  FieldRow,
  SmallSwitch,
  compactInput,
  compactSelectTrigger,
} from "./fields";
import { confirmAction } from "@/components/ui/confirm-dialog";

const STATUS_STYLES: Record<string, string> = {
  Pending:
    "bg-amber-100 text-amber-800 dark:bg-amber-900/20 dark:text-amber-400",
  Approved:
    "bg-green-100 text-green-800 dark:bg-green-900/20 dark:text-green-400",
  Rejected: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-400",
};

const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * A doctor's leave, inside their staff record: the history with its status,
 * approve or reject what is pending, and apply for new leave. The same records
 * as Schedules › Leaves, and approved leave closes the doctor's slots.
 */
export function StaffLeaveManager({ doctorId }: { doctorId: string }) {
  // The leave endpoints accept any of the schedule-read permissions
  // (schedules.controller SCHEDULE_READ_PERMISSIONS); without one the
  // actions are hidden rather than refused.
  const { can } = useAuth();
  const canManageLeave =
    can("schedule", "read") ||
    can("opd.appointment", "booking") ||
    can("opd.consultation", ["emr", "view"]);
  const [leaves, setLeaves] = useState<ScheduleLeave[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [doctors, setDoctors] = useState<ScheduleDoctorMeta[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setLeaves(await schedulesService.getScheduleLeaves({ doctorId }));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load leave",
      );
    } finally {
      setLoading(false);
    }
  }, [doctorId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!formOpen || doctors.length > 0) return;
    void schedulesService
      .getScheduleDoctors()
      .then((items) => setDoctors(items.filter((item) => item.id !== doctorId)))
      .catch(() => setDoctors([]));
  }, [doctorId, doctors.length, formOpen]);

  const decide = async (
    leave: ScheduleLeave,
    status: "Approved" | "Rejected",
  ) => {
    setBusyId(leave.id);
    try {
      await schedulesService.updateScheduleLeave(leave.id, {
        doctorId: leave.doctor.id,
        startDate: leave.startDate,
        endDate: leave.endDate,
        leaveType: leave.leaveType,
        reason: leave.reason,
        coveringDoctorId: leave.coveringDoctor?.id ?? null,
        notifyPatients: leave.notifyPatients,
        notes: leave.notes,
        status,
      } as Parameters<typeof schedulesService.updateScheduleLeave>[1]);
      toast.success(
        status === "Approved" ? "Leave approved" : "Leave rejected",
      );
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update leave",
      );
    } finally {
      setBusyId(null);
    }
  };

  const cancel = async (leave: ScheduleLeave) => {
    const period =
      leave.startDate === leave.endDate
        ? leave.startDate
        : `${leave.startDate} to ${leave.endDate}`;
    const confirmed = await confirmAction({
      title: `Cancel the leave for ${period}?`,
      description: "The leave request is withdrawn and the days become bookable again.",
      confirmLabel: "Cancel leave",
      cancelLabel: "Keep leave",
    });
    if (!confirmed) return;
    setBusyId(leave.id);
    try {
      await schedulesService.cancelScheduleLeave(leave.id);
      toast.success("Leave request cancelled");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to cancel leave",
      );
    } finally {
      setBusyId(null);
    }
  };

  const sorted = sortLeavesNewestFirst(leaves);
  const summary = summariseLeaves(leaves, todayIso());

  return (
    <div className="mt-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[12.5px] font-medium">Leave history</p>
        {canManageLeave ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-[12px]"
            onClick={() => setFormOpen(true)}
          >
            <CalendarPlus className="mr-1.5 size-3.5" />
            Apply leave
          </Button>
        ) : null}
      </div>

      <div className="overflow-hidden rounded-[9px] border border-border">
        <div className="hidden grid-cols-[minmax(0,1.4fr)_50px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] gap-3 border-b border-border bg-muted/40 px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted-foreground md:grid">
          <span>Dates</span>
          <span>Days</span>
          <span>Type</span>
          <span>Covering</span>
          <span>Status</span>
        </div>
        {loading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : sorted.length === 0 ? (
          <p className="px-3 py-5 text-center text-[12.5px] text-muted-foreground">
            No leave recorded yet.
          </p>
        ) : (
          sorted.map((leave) => (
            <div
              key={leave.id}
              className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border px-3 py-2.5 text-[12.5px] first:border-t-0 md:grid-cols-[minmax(0,1.4fr)_50px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.3fr)] md:items-center"
            >
              <span className="font-medium" title={leave.reason}>
                {formatLeaveRange(leave.startDate, leave.endDate)}
              </span>
              <span className="tabular-nums text-muted-foreground md:text-foreground">
                {leaveDayCount(leave.startDate, leave.endDate)}{" "}
                <span className="md:hidden">days</span>
              </span>
              <span>{leave.leaveType}</span>
              <span className="truncate text-muted-foreground">
                {leave.coveringDoctor?.fullName ?? "—"}
              </span>
              <div className="col-span-2 flex flex-wrap items-center gap-1.5 md:col-span-1">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px] font-medium",
                    STATUS_STYLES[leave.status],
                  )}
                >
                  {leave.status}
                </span>
                {canManageLeave && leave.status === "Pending" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11.5px] text-green-700"
                      disabled={busyId === leave.id}
                      onClick={() => void decide(leave, "Approved")}
                    >
                      Approve
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11.5px]"
                      disabled={busyId === leave.id}
                      onClick={() => void decide(leave, "Rejected")}
                    >
                      Reject
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11.5px] text-destructive"
                      disabled={busyId === leave.id}
                      onClick={() => void cancel(leave)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          ))
        )}
      </div>
      <p className="mt-1.5 text-[11.5px] text-muted-foreground">
        Pending: {summary.pendingDays} days · Approved this year:{" "}
        {summary.approvedThisYear} days. Approved leave closes the doctor&apos;s
        slots for those dates.
      </p>

      <ApplyLeaveDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        doctorId={doctorId}
        doctors={doctors}
        onSaved={() => void load()}
      />
    </div>
  );
}

function ApplyLeaveDialog({
  open,
  onOpenChange,
  doctorId,
  doctors,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  doctorId: string;
  doctors: ScheduleDoctorMeta[];
  onSaved: () => void;
}) {
  const form = useForm<StaffLeaveFormValues>({
    resolver: zodResolver(staffLeaveFormSchema),
    defaultValues: emptyStaffLeaveForm(),
  });
  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  useEffect(() => {
    if (open) reset(emptyStaffLeaveForm());
  }, [open, reset]);

  const onSubmit = async (values: StaffLeaveFormValues) => {
    try {
      await schedulesService.createScheduleLeave({
        doctorId,
        startDate: values.startDate,
        endDate: values.endDate,
        leaveType: values.leaveType,
        reason: values.reason.trim(),
        coveringDoctorId: values.coveringDoctorId || null,
        notifyPatients: values.notifyPatients,
      });
      toast.success("Leave added");
      onSaved();
      onOpenChange(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to add leave";
      const lowered = message.toLowerCase();
      if (lowered.includes("date") || lowered.includes("overlap")) {
        setError("startDate", { type: "server", message });
      }
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Apply leave</DialogTitle>
        </DialogHeader>
        {/* Its own form element: this dialog sits over the staff form, and
            submitting it must not submit that one. */}
        <form
          onSubmit={(event) => {
            event.stopPropagation();
            void handleSubmit(onSubmit)(event);
          }}
          className="space-y-3"
        >
          <FieldRow>
            <Field label="Type" required error={errors.leaveType?.message}>
              <Controller
                control={control}
                name="leaveType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger className={compactSelectTrigger}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent hideSearch>
                      {STAFF_LEAVE_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {type}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Covering doctor">
              <Controller
                control={control}
                name="coveringDoctorId"
                render={({ field }) => (
                  <Select
                    value={field.value || "none"}
                    onValueChange={(value) =>
                      field.onChange(value === "none" ? "" : value)
                    }
                  >
                    <SelectTrigger className={compactSelectTrigger}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No cover</SelectItem>
                      {doctors.map((doctor) => (
                        <SelectItem key={doctor.id} value={doctor.id}>
                          {doctor.fullName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          </FieldRow>
          <FieldRow>
            <Field
              label="From"
              htmlFor="leave-start"
              required
              error={errors.startDate?.message}
            >
              <Input
                id="leave-start"
                type="date"
                className={compactInput}
                {...register("startDate")}
              />
            </Field>
            <Field
              label="To"
              htmlFor="leave-end"
              required
              error={errors.endDate?.message}
            >
              <Input
                id="leave-end"
                type="date"
                className={compactInput}
                {...register("endDate")}
              />
            </Field>
          </FieldRow>
          <Field
            label="Reason"
            htmlFor="leave-reason"
            required
            error={errors.reason?.message}
          >
            <Textarea
              id="leave-reason"
              rows={3}
              className="text-[13px]"
              {...register("reason")}
            />
          </Field>
          <Controller
            control={control}
            name="notifyPatients"
            render={({ field }) => (
              <label className="flex items-center gap-2.5 text-[12.5px]">
                <SmallSwitch
                  checked={field.value}
                  onCheckedChange={field.onChange}
                  label="Notify booked patients"
                />
                Notify booked patients
              </label>
            )}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Add leave
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
