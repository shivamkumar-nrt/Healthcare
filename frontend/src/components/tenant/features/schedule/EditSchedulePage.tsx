"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useParams, usePathname } from "next/navigation";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  collectScheduleFormErrors,
  scheduleFormSchema,
  type ScheduleFormValues,
  toScheduleFormValues,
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

export function EditSchedulePage() {
  const params = useParams<{ id?: string }>();
  const pathname = usePathname();
  const basePath = getScheduleRouteBase(pathname);
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const {
    activeBranch,
    isHeaderPinned,
    setActiveBranchId,
    setIsHeaderPinned,
    navigateTo,
  } = useTenantDashboardContext();
  const [doctors, setDoctors] = useState<ScheduleDoctorMeta[]>([]);
  const [departments, setDepartments] = useState<ScheduleDepartmentMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [initialValues, setInitialValues] = useState<ScheduleFormValues | null>(null);
  const [doctorName, setDoctorName] = useState("Schedule");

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
    defaultValues: {
      doctorId: "",
      departmentId: "",
      branchId: "",
      sessions: [],
    },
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
    if (!id) {
      navigateTo(basePath, { replace: true });
      return;
    }

    const load = async () => {
      try {
        setLoading(true);
        const [doctorItems, departmentItems, schedule] = await Promise.all([
          schedulesService.getScheduleDoctors(),
          schedulesService.getScheduleDepartments(),
          schedulesService.getScheduleById(id),
        ]);

        const formValues = toScheduleFormValues(schedule);
        setDoctors(doctorItems);
        setDepartments(departmentItems);
        setDoctorName(schedule.doctor.fullName);
        setInitialValues(formValues);
        setActiveBranchId(schedule.branch.id);
        reset(formValues);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load schedule",
        );
        navigateTo(basePath, { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [id, basePath, navigateTo, reset, setActiveBranchId]);

  useEffect(() => {
    if (activeBranch?.id && watch("branchId") !== activeBranch.id) {
      setValue("branchId", activeBranch.id, { shouldValidate: true });
    }
  }, [activeBranch?.id, setValue, watch]);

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
    if (!selectedDoctor || !initialValues) {
      return;
    }

    if (
      selectedDoctor.departmentId &&
      watch("departmentId") !== selectedDoctor.departmentId
    ) {
      setValue("departmentId", selectedDoctor.departmentId, { shouldValidate: true });
    }
  }, [initialValues, selectedDoctor, setValue, watch]);

  // Session-level issues live at errors.sessions[i].<field>, which the calendar has
  // no way to surface on its own.
  const sessionErrorMessages = useMemo(
    () => collectScheduleFormErrors({ sessions: errors.sessions }, sessions),
    [errors.sessions, sessions],
  );

  const handleReset = () => {
    if (initialValues) {
      reset(initialValues);
    }
  };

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
    if (!id) {
      return;
    }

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
      await schedulesService.updateSchedule(id, toSchedulePayload(values));
      toast.success("Schedule updated successfully");
      navigateTo(`${basePath}/${id}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to update schedule";
      if (mapScheduleValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  if (!id) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Edit Schedule"
        breadcrumbs={[
          { label: pathname.startsWith("/administration") ? "Administration" : "Team" },
          { label: "Schedules", onClick: () => navigateTo(basePath) },
          { label: doctorName },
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
            label: saving ? "Saving Changes" : "Save Changes",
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
                  Update the department, doctor, and weekly sessions for this
                  schedule in the selected top-bar branch.
                </p>
                <p className="mt-2 text-xs text-gray-500 dark:text-zinc-500">
                  Active branch: {activeBranch?.name ?? "Select a branch from the top navbar"}
                </p>
              </div>
              <div className="space-y-4">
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
                              <SelectItem key={doctor.id} value={doctor.id}>
                                {doctor.fullName}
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
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4">
            {loading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-5 h-5 animate-spin text-gray-400" />
              </div>
            ) : (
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
            )}
          </div>
        </div>

        {!loading && !selectedDoctor && (
          <div className="flex items-center justify-center py-12">
            <div className="text-center">
              <h2 className="text-xl text-gray-900 dark:text-white mb-2">
                Schedule Not Found
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
                The schedule you&apos;re looking for doesn&apos;t exist.
              </p>
              <Button onClick={() => navigateTo(basePath)}>
                Back to Schedules
              </Button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
