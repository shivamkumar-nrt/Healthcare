"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { usePathname } from "next/navigation";
import { Check, Loader2, RotateCcw, Users } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  collectScheduleFormErrors,
  emptyScheduleFormValues,
  scheduleFormSchema,
  type ScheduleFormValues,
  toSchedulePayload,
} from "@/components/tenant/features/schedule/schedule-form";
import { getAvatarColor, getScheduleRouteBase } from "@/components/tenant/features/schedule/schedule-utils";
import {
  WeeklyScheduleCalendar,
  type Session,
} from "@/components/tenant/features/schedule/components/WeeklyScheduleCalendar";
import {
  type ScheduleDepartmentMeta,
  type ScheduleDoctorMeta,
  schedulesService,
} from "@/services/schedules.service";

function mapScheduleValidationError(
  message: string,
  setError: ReturnType<typeof useForm<ScheduleFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  /*
   * "An active schedule already exists for this doctor and branch."
   *
   * It contains the word "doctor", so the generic mapping below claimed it and
   * the toast became "Please fix the highlighted field and try again" — advice
   * for a problem no edit to this form can solve. A doctor may hold one active
   * schedule per branch; the way forward is to open the one that exists, not to
   * change a field. So it is handled first, and said in full.
   */
  if (lowered.includes("already exists")) {
    setError("doctorId", { type: "server", message });
    return false;
  }
  if (lowered.includes("doctor")) {
    setError("doctorId", { type: "server", message });
    return true;
  }
  if (lowered.includes("department")) {
    setError("departmentId", { type: "server", message });
    return true;
  }
  if (lowered.includes("branch")) {
    setError("branchId", { type: "server", message });
    return true;
  }
  if (lowered.includes("session")) {
    setError("sessions", { type: "server", message });
    return true;
  }
  return false;
}

export function CreateSchedulePage() {
  const pathname = usePathname();
  const basePath = getScheduleRouteBase(pathname);
  const {
    activeBranch,
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
  } = useTenantDashboardContext();
  const [doctors, setDoctors] = useState<ScheduleDoctorMeta[]>([]);
  const [departments, setDepartments] = useState<ScheduleDepartmentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const {
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ScheduleFormValues>({
    resolver: zodResolver(scheduleFormSchema),
    defaultValues: emptyScheduleFormValues,
  });

  const departmentId = watch("departmentId");
  const doctorId = watch("doctorId");
  const sessions = watch("sessions");
  const filteredDoctors = useMemo(
    () =>
      departmentId
        ? doctors.filter((doctor) => doctor.departmentId === departmentId)
        : [],
    [departmentId, doctors],
  );

  const selectedDoctor = useMemo(
    () => doctors.find((doctor) => doctor.id === doctorId) ?? null,
    [doctorId, doctors],
  );

  useEffect(() => {
    // Nothing to ask until the branch is known: the doctor list is scoped to
    // the branch this form will write to, so loading it early would ask about
    // the wrong one and then have to ask again.
    if (!activeBranch?.id) {
      return;
    }

    const loadMetadata = async () => {
      try {
        setLoading(true);
        const [doctorItems, departmentItems] = await Promise.all([
          schedulesService.getScheduleDoctors(activeBranch.id),
          schedulesService.getScheduleDepartments(),
        ]);
        setDoctors(doctorItems);
        setDepartments(departmentItems);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load schedule metadata",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadMetadata();
  }, [activeBranch?.id]);

  useEffect(() => {
    if (activeBranch?.id) {
      setValue("branchId", activeBranch.id, {
        shouldValidate: true,
      });
    }
  }, [activeBranch?.id, setValue]);

  useEffect(() => {
    if (!departmentId || !doctorId) {
      return;
    }

    const doctorMatchesDepartment = doctors.some(
      (doctor) => doctor.id === doctorId && doctor.departmentId === departmentId,
    );

    if (!doctorMatchesDepartment) {
      setValue("doctorId", "", {
        shouldValidate: true,
        shouldDirty: true,
      });
    }
  }, [departmentId, doctorId, doctors, setValue]);

  useEffect(() => {
    if (!selectedDoctor) {
      return;
    }

    if (selectedDoctor.departmentId && departmentId !== selectedDoctor.departmentId) {
      setValue("departmentId", selectedDoctor.departmentId, {
        shouldValidate: true,
      });
    }
  }, [departmentId, selectedDoctor, setValue]);

  // Session-level issues live at errors.sessions[i].<field>, which the calendar has
  // no way to surface on its own.
  const sessionErrorMessages = useMemo(
    () => collectScheduleFormErrors({ sessions: errors.sessions }, sessions),
    [errors.sessions, sessions],
  );

  const handleReset = () =>
    reset({
      ...emptyScheduleFormValues,
      branchId: activeBranch?.id ?? "",
    });

  // Without this, a failed validation aborts handleSubmit with no toast, no request
  // and no visible error for anything nested under sessions — the save button simply
  // looks dead.
  const onInvalid = (formErrors: typeof errors) => {
    const messages = collectScheduleFormErrors(formErrors, sessions);
    const [first, ...rest] = messages;

    toast.error(first ?? "Please review the schedule before saving", {
      description: rest.length > 0 ? rest.join("\n") : undefined,
    });
  };

  const onSubmit = async (values: ScheduleFormValues) => {
    try {
      setSaving(true);
      if (!activeBranch?.id) {
        setError("branchId", {
          type: "manual",
          message: "Select a branch from the top navbar first",
        });
        toast.error("Select a branch from the top navbar first");
        return;
      }
      await schedulesService.createSchedule(toSchedulePayload(values));
      toast.success("Schedule created successfully");
      navigateTo(basePath);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create schedule";
      if (mapScheduleValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Create Schedule"
        breadcrumbs={[
          { label: pathname.startsWith("/administration") ? "Administration" : "Team" },
          {
            label: "Schedules",
            onClick: () => navigateTo(basePath),
          },
          { label: "Create Schedule" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: loading || saving,
          },
          {
            label: saving ? "Saving Schedule" : "Save Schedule",
            icon: saving ? Loader2 : Check,
            onClick: handleSubmit(onSubmit, onInvalid),
            variant: "primary",
            disabled: loading || saving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1">
                  Schedule Details
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Choose a department, then a doctor, then build the recurring
                  weekly schedule for the selected top-bar branch.
                </p>
                <p className="mt-2 text-xs text-gray-500 dark:text-zinc-500">
                  Active branch: {activeBranch?.name ?? "Select a branch from the top navbar"}
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                      Department
                    </Label>
                    <Controller
                      control={control}
                      name="departmentId"
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a department..." />
                          </SelectTrigger>
                          <SelectContent>
                            {departments.map((department) => (
                              <SelectItem key={department.id} value={department.id}>
                                {department.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.departmentId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.departmentId.message}</p>
                    )}
                  </div>

                  <div>
                    <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                      Doctor
                    </Label>
                    <Controller
                      control={control}
                      name="doctorId"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                          disabled={!departmentId}
                        >
                          <SelectTrigger>
                            <SelectValue
                              placeholder={
                                departmentId
                                  ? "Select a doctor..."
                                  : "Select a department first"
                              }
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {filteredDoctors.map((doctor) => (
                              /*
                               * A doctor who already has an active schedule at
                               * this branch cannot be given a second one — the
                               * server refuses it. Disabled and labelled with
                               * the reason, rather than selectable and then
                               * rejected on save, which is what made this
                               * screen look broken to anyone whose branch was
                               * already fully rostered.
                               */
                              <SelectItem
                                key={doctor.id}
                                value={doctor.id}
                                disabled={Boolean(doctor.activeScheduleId)}
                              >
                                {doctor.activeScheduleId
                                  ? `${doctor.fullName} — already scheduled here`
                                  : doctor.fullName}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.doctorId?.message && (
                      <p className="mt-1 text-xs text-red-500">{errors.doctorId.message}</p>
                    )}
                  </div>
                </div>

                {errors.branchId?.message && (
                  <p className="text-xs text-red-500">{errors.branchId.message}</p>
                )}

                {selectedDoctor && (
                  <div className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-zinc-900 rounded-lg border border-gray-100 dark:border-zinc-800">
                    <Avatar className="w-10 h-10">
                      <AvatarFallback
                        className="text-white text-sm"
                        style={{ backgroundColor: getAvatarColor(selectedDoctor.id) }}
                      >
                        {selectedDoctor.avatar}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm text-gray-900 dark:text-white">
                        {selectedDoctor.fullName}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-zinc-500">
                        {selectedDoctor.departmentName ?? "No department"} &middot;{" "}
                        {selectedDoctor.specialization ?? "No specialization"}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4">
            {doctorId ? (
              <>
                <WeeklyScheduleCalendar
                  sessions={sessions as Session[]}
                  onSessionsChange={(nextSessions) =>
                    setValue("sessions", nextSessions as ScheduleFormValues["sessions"], {
                      shouldValidate: true,
                      shouldDirty: true,
                    })
                  }
                />
                {sessionErrorMessages.length > 0 && (
                  <ul className="mt-3 space-y-1">
                    {sessionErrorMessages.map((message) => (
                      <li key={message} className="text-xs text-red-500">
                        {message}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center py-16 text-center">
                <Users className="w-10 h-10 text-gray-300 dark:text-zinc-700 mb-3" />
                <h3 className="text-sm text-gray-900 dark:text-white mb-1">
                  Select Department and Doctor
                </h3>
                <p className="text-xs text-gray-500 dark:text-zinc-500">
                  Choose a department and doctor above to start building the weekly
                  schedule.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
