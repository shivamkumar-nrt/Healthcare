"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { Save, X } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";

import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  AppointmentBookingForm,
  type AppointmentFormInitialValues,
  type AppointmentFormSubmitPayload,
  type QuickBookPatient,
} from "@/components/tenant/features/schedule/AppointmentBookingForm";
import {
  mapAppointmentDoctorsToQuickBook,
  mapSchedulesToQuickBook,
} from "@/components/tenant/features/schedule/CreateAppointmentPage.helpers";
import type { QuickBookDoctorSchedule } from "@/components/tenant/features/schedule/ScheduleCalendarQuickBookSidebar.helpers";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/components/ui/utils";
import { formatPhoneForInput, normalizePhoneForApi } from "@/lib/phone-format";
import { appointmentsService } from "@/services/appointments.service";
import {
  departmentsService,
  type DepartmentOption,
} from "@/services/departments.service";
import { createPatient, getPatientById } from "@/services/patients.service";
import {
  procedureBookingsService,
  type ProcedureBookingType,
} from "@/services/procedure-bookings.service";
import {
  procedureCatalogService,
  type ProcedureCatalogDetail,
} from "@/services/procedure-catalog.service";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import {
  procedureRoomsService,
  type ProcedureRoomListItem,
} from "@/services/procedure-rooms.service";
import { schedulesService } from "@/services/schedules.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
  CustomPackageBuilder,
  createCustomPackage,
} from "./CustomPackageBuilder";
import {
  SCHEDULE_PROCEDURE_ANESTHESIA_OPTIONS,
  customPackageFormSchema,
  emptyCustomPackageFormValues,
  type CustomPackageFormValues,
} from "./schedule-procedure.helpers";

type ProcedureOption = Pick<
  ProcedureCatalogDetail,
  | "id"
  | "name"
  | "code"
  | "category"
  | "estimatedDurationMinutes"
  | "totalCost"
  | "departmentId"
>;

const bookingConfigSchema = z.object({
  bookingType: z.enum(["catalog", "package"]),
  procedureId: z.string().optional(),
  packageId: z.string().optional(),
  roomId: z.string().optional(),
  consentStatus: z.enum(["Pending", "Signed", "Waived"]),
  anesthesiaType: z.string().optional(),
  anesthesiologist: z.string().trim().max(255).optional(),
  specialInstructions: z.string().optional(),
});

type BookingConfigValues = z.infer<typeof bookingConfigSchema>;

const procedureBookingFormId = "procedure-booking-form";

function mapPatientsToQuickBook(
  patients: Awaited<
    ReturnType<typeof appointmentsService.getAppointmentPatients>
  >,
): QuickBookPatient[] {
  return patients.map((patient) => ({
    id: patient.id,
    patientNumber: patient.patientNumber,
    name: patient.fullName,
    email: patient.email ?? "",
    phone: formatPhoneForInput(patient.phone ?? ""),
  }));
}

function mapPatientDetailToQuickBook(
  patient: Awaited<ReturnType<typeof getPatientById>>,
): QuickBookPatient {
  return {
    id: patient.id,
    patientNumber: patient.patientNumber,
    name: patient.name,
    email: patient.email ?? "",
    phone: formatPhoneForInput(patient.phone ?? ""),
  };
}

function getProcedureVisitType(
  category: string | null | undefined,
): "Procedure" | "Surgery" {
  return category === "Major" || category === "Surgical"
    ? "Surgery"
    : "Procedure";
}

export function ScheduleProcedurePage() {
  const searchParams = useSearchParams();
  const preselectedPatientId = searchParams.get("patientId") ?? "";
  const { activeBranch, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // A custom package is saved as a new package before it is booked.
  const canCreateCustomPackage = can("procedure.packages", "create");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [patients, setPatients] = useState<QuickBookPatient[]>([]);
  const [preselectedPatient, setPreselectedPatient] =
    useState<QuickBookPatient | null>(null);
  const [schedules, setSchedules] = useState<QuickBookDoctorSchedule[]>([]);
  const [procedures, setProcedures] = useState<ProcedureOption[]>([]);
  const [packages, setPackages] = useState<ProcedurePackage[]>([]);
  const [rooms, setRooms] = useState<ProcedureRoomListItem[]>([]);
  const [packageProcedureDetails, setPackageProcedureDetails] = useState<
    Record<string, ProcedureCatalogDetail>
  >({});
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [sourceMode, setSourceMode] = useState<
    "catalog" | "package" | "custom"
  >(searchParams.get("type") === "package" ? "package" : "catalog");

  const customForm = useForm<CustomPackageFormValues>({
    resolver: zodResolver(customPackageFormSchema),
    defaultValues: emptyCustomPackageFormValues,
  });

  const {
    control,
    setError,
    setValue,
    formState: { errors },
    getValues,
  } = useForm<BookingConfigValues>({
    resolver: zodResolver(bookingConfigSchema),
    defaultValues: {
      bookingType:
        searchParams.get("type") === "package" ? "package" : "catalog",
      procedureId:
        searchParams.get("type") === "catalog"
          ? (searchParams.get("id") ?? "")
          : "",
      packageId:
        searchParams.get("type") === "package"
          ? (searchParams.get("id") ?? "")
          : "",
      roomId: "",
      consentStatus: "Pending",
      anesthesiaType: "",
      anesthesiologist: "",
      specialInstructions: "",
    },
  });

  const bookingType = useWatch({ control, name: "bookingType" });
  const procedureId = useWatch({ control, name: "procedureId" });
  const packageId = useWatch({ control, name: "packageId" });
  const customLines = useWatch({ control: customForm.control, name: "lines" });
  const customPackageName = useWatch({
    control: customForm.control,
    name: "name",
  });

  const selectedProcedure = useMemo(
    () => procedures.find((item) => item.id === procedureId) ?? null,
    [procedures, procedureId],
  );
  const selectedPackage = useMemo(
    () => packages.find((item) => item.id === packageId) ?? null,
    [packages, packageId],
  );
  const fixedVisitType = useMemo(() => {
    if (sourceMode === "custom") {
      const hasSurgeryItem = (customLines ?? []).some((line) => {
        if (line.mode !== "existing" || !line.procedureId) {
          return false;
        }
        const detail = procedures.find((item) => item.id === line.procedureId);
        return detail
          ? getProcedureVisitType(detail.category) === "Surgery"
          : false;
      });
      return hasSurgeryItem ? "Surgery" : "Procedure";
    }

    if (bookingType === "catalog") {
      return getProcedureVisitType(selectedProcedure?.category);
    }

    const hasSurgeryItem = selectedPackage?.procedures.some((item) => {
      const detail = packageProcedureDetails[item.procedureId];
      return detail && getProcedureVisitType(detail.category) === "Surgery";
    });
    return hasSurgeryItem ? "Surgery" : "Procedure";
  }, [
    sourceMode,
    customLines,
    procedures,
    bookingType,
    packageProcedureDetails,
    selectedPackage?.procedures,
    selectedProcedure?.category,
  ]);
  const appointmentInitialValues = useMemo<AppointmentFormInitialValues>(
    () => ({
      patientId: preselectedPatient?.id,
      patientName: preselectedPatient?.name,
      patientPhone: preselectedPatient?.phone,
      patientEmail: preselectedPatient?.email,
      reason:
        sourceMode === "custom"
          ? (customPackageName ?? "")
          : bookingType === "package"
            ? (selectedPackage?.name ?? "")
            : (selectedProcedure?.name ?? ""),
    }),
    [
      sourceMode,
      customPackageName,
      bookingType,
      preselectedPatient?.email,
      preselectedPatient?.id,
      preselectedPatient?.name,
      preselectedPatient?.phone,
      selectedPackage?.name,
      selectedProcedure?.name,
    ],
  );

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [
          patientResponse,
          scheduleResponse,
          procedureResponse,
          packageResponse,
          roomResponse,
          departmentResponse,
          preselectedPatientResponse,
          doctorsResponse,
        ] = await Promise.all([
          appointmentsService.getAppointmentPatients("", 20),
          schedulesService.getSchedules(
            { branchId: activeBranch?.id, archived: false },
            { page: 1, pageSize: 200 },
            { field: "doctorName", direction: "ASC" },
          ),
          procedureCatalogService.listProcedures(
            { status: "Active" },
            { page: 1, pageSize: 200 },
            { field: "name", direction: "ASC" },
          ),
          // The branch being booked into: its own packages and rooms only.
          procedurePackagesService.listPackages(
            { status: "Active", branchId: activeBranch?.id },
            { page: 1, pageSize: 200 },
            { field: "name", direction: "ASC" },
          ),
          procedureRoomsService.listRooms(
            { branchId: activeBranch?.id },
            { page: 1, pageSize: 100 },
            { field: "name", direction: "ASC" },
          ),
          departmentsService.getDepartmentOptions(),
          preselectedPatientId
            ? getPatientById(preselectedPatientId)
            : Promise.resolve(null),
          // Full clinic doctor list, so a lead surgeon who has no schedule yet
          // is still selectable (best-effort; empty on permission failure).
          appointmentsService.getAppointmentDoctors().catch(() => []),
        ]);

        const patientOptions = mapPatientsToQuickBook(patientResponse);
        const selectedPatient = preselectedPatientResponse
          ? mapPatientDetailToQuickBook(preselectedPatientResponse)
          : null;
        setPreselectedPatient(selectedPatient);
        setPatients(
          selectedPatient
            ? [
                selectedPatient,
                ...patientOptions.filter(
                  (patient) => patient.id !== selectedPatient.id,
                ),
              ]
            : patientOptions,
        );
        const scheduledSchedules = mapSchedulesToQuickBook(
          scheduleResponse.data,
        );
        const scheduledDoctorIds = new Set(
          scheduledSchedules.map((schedule) => schedule.doctorId),
        );
        const unscheduledSchedules = mapAppointmentDoctorsToQuickBook(
          doctorsResponse,
          activeBranch?.id,
        ).filter((doctor) => !scheduledDoctorIds.has(doctor.doctorId));
        setSchedules([...scheduledSchedules, ...unscheduledSchedules]);
        setProcedures(
          procedureResponse.data.map((item) => ({
            id: item.id,
            code: item.code,
            name: item.name,
            category: item.category,
            estimatedDurationMinutes: item.estimatedDurationMinutes,
            totalCost: item.totalCost,
            departmentId: item.departmentId,
          })),
        );
        setPackages(packageResponse.data.filter((item) => item.isActive));
        setRooms(roomResponse.data.filter((item) => item.isActive));
        setDepartments(
          departmentResponse.filter((department) => department.isActive),
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load procedure booking form",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [activeBranch?.id, preselectedPatientId]);

  useEffect(() => {
    if (!selectedPackage) {
      return;
    }

    const missingProcedureIds = selectedPackage.procedures
      .map((item) => item.procedureId)
      .filter((id) => !packageProcedureDetails[id]);
    if (!missingProcedureIds.length) {
      return;
    }

    let cancelled = false;
    void Promise.all(
      missingProcedureIds.map((id) =>
        procedureCatalogService.getProcedureById(id),
      ),
    )
      .then((details) => {
        if (cancelled) {
          return;
        }
        setPackageProcedureDetails((current) => ({
          ...current,
          ...Object.fromEntries(details.map((detail) => [detail.id, detail])),
        }));
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Failed to load package procedure details");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [packageProcedureDetails, selectedPackage]);

  const searchProcedurePatients = useCallback(
    async (query: string) =>
      mapPatientsToQuickBook(
        await appointmentsService.getAppointmentPatients(query, 10),
      ),
    [],
  );

  // For a "New" custom-package line: reuse an existing catalog procedure if one
  // with the same name already exists in the department (avoids the per-tenant
  // unique-name 400), otherwise create it with a minimal name + price payload.
  const handleSubmit = async (payload: AppointmentFormSubmitPayload) => {
    // Tracks a package created in THIS submit so we can roll it back if a later
    // step (e.g. booking) fails, avoiding orphaned packages.
    let createdPackageId: string | null = null;
    try {
      setSaving(true);

      if (!activeBranch?.id) {
        throw new Error("Select a branch from the top navbar first");
      }

      const config = getValues();
      let resolvedBookingType: ProcedureBookingType =
        config.bookingType as ProcedureBookingType;
      let resolvedProcedureId = config.procedureId;
      let resolvedPackageId = config.packageId;

      if (sourceMode === "custom") {
        const valid = await customForm.trigger();
        if (!valid) {
          throw new Error("Complete the custom package details before booking");
        }
        const customPackage = await createCustomPackage(
          customForm.getValues(),
          procedures,
          activeBranch.id,
        );
        createdPackageId = customPackage.id;
        resolvedBookingType = "package";
        resolvedPackageId = customPackage.id;
        resolvedProcedureId = "";
      } else if (sourceMode === "catalog") {
        if (!config.procedureId) {
          setError("procedureId", {
            type: "manual",
            message: "Select a procedure",
          });
          throw new Error("Select a procedure before booking");
        }
      } else if (!config.packageId) {
        setError("packageId", {
          type: "manual",
          message: "Select a package",
        });
        throw new Error("Select a package before booking");
      }

      let patientId = payload.patientId;
      if (!patientId) {
        const createdPatient = await createPatient({
          fullName: payload.patientName,
          phone: normalizePhoneForApi(payload.patientPhone),
          email: payload.patientEmail || undefined,
          registerAsFamilyMember: payload.registerAsFamilyMember,
          familyRelation: payload.familyRelation,
        });
        patientId = createdPatient.id;
      }

      const booking = await procedureBookingsService.createProcedureBooking({
        patientId,
        doctorId: payload.doctorId,
        branchId: activeBranch.id,
        appointmentDate: payload.date,
        startTime: payload.time,
        bookingType: resolvedBookingType,
        procedureId:
          resolvedBookingType === "catalog" ? resolvedProcedureId : undefined,
        packageId:
          resolvedBookingType === "package" ? resolvedPackageId : undefined,
        roomId: config.roomId || undefined,
        consentStatus: config.consentStatus,
        anesthesiaType: config.anesthesiaType || undefined,
        anesthesiologist: config.anesthesiologist || undefined,
        specialInstructions: config.specialInstructions || undefined,
        paymentState: payload.paymentState === "paid" ? "paid" : "pending",
        paymentMethod: payload.paymentMethod,
      });

      // Booking succeeded — keep the package even if navigation throws.
      createdPackageId = null;

      toast.success("Procedure booked successfully");
      if (booking.bookingType === "package") {
        navigateTo(`/procedures/scheduled?procedureBookingId=${booking.id}`, {
          replace: true,
        });
        return;
      }

      const firstCaseId = booking.scheduledCases[0]?.id;
      navigateTo(
        firstCaseId
          ? `/procedures/scheduled/${firstCaseId}`
          : `/procedures/scheduled?procedureBookingId=${booking.id}`,
        { replace: true },
      );
    } catch (error) {
      if (createdPackageId) {
        void procedurePackagesService
          .deletePackage(createdPackageId)
          .catch(() => {
            /* best-effort cleanup of the orphaned package */
          });
      }
      const message =
        error instanceof Error ? error.message : "Failed to book procedure";
      toast.error(message);
      throw error;
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <ProcedurePageSkeleton variant="form" />;
  }

  return (
    <>
      <PageHeader
        title="Schedule Procedure"
        breadcrumbs={[
          {
            label: "Procedures",
            onClick: () => navigateTo("/procedures/scheduled"),
          },
          {
            label: "Calendar",
            onClick: () => navigateTo("/procedures/scheduled"),
          },
          { label: "New" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: X,
            onClick: () => navigateTo("/procedures/scheduled"),
            variant: "outline",
          },
          {
            label: "Book",
            icon: Save,
            onClick: () => {
              const formElement = document.getElementById(
                procedureBookingFormId,
              );
              if (formElement instanceof HTMLFormElement) {
                formElement.requestSubmit();
              }
            },
            variant: "primary",
            disabled: saving,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          <div className="border-b border-gray-200 px-4 py-5 dark:border-zinc-800 md:px-6">
            <div className="grid items-start gap-4 md:grid-cols-[280px_1fr] md:gap-8">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Procedure Source
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                  Book a single procedure, an existing package, or build a
                  custom package on the fly.
                </p>
              </div>
              <div className="space-y-4">
                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-zinc-800 dark:bg-zinc-900">
                  {(["catalog", "package", "custom"] as const)
                    .filter((mode) => mode !== "custom" || canCreateCustomPackage)
                    .map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setSourceMode(mode);
                        if (mode === "catalog") {
                          setValue("bookingType", "catalog");
                          setValue("packageId", "");
                        } else {
                          setValue("bookingType", "package");
                          setValue("procedureId", "");
                          if (mode === "package") {
                            setValue("packageId", "");
                          }
                        }
                      }}
                      className={cn(
                        "h-8 rounded-md px-3 text-xs font-medium transition",
                        sourceMode === mode
                          ? "bg-white text-gray-900 shadow-sm dark:bg-black dark:text-white"
                          : "text-gray-500 hover:text-gray-900 dark:text-zinc-400 dark:hover:text-white",
                      )}
                    >
                      {mode === "catalog"
                        ? "Single Procedure"
                        : mode === "package"
                          ? "Package"
                          : "Custom Package"}
                    </button>
                  ))}
                </div>

                {sourceMode === "catalog" ? (
                  <div className="max-w-xl">
                    <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                      Procedure <span className="text-red-500">*</span>
                    </Label>
                    <Controller
                      control={control}
                      name="procedureId"
                      render={({ field }) => (
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select procedure" />
                          </SelectTrigger>
                          <SelectContent
                            searchable
                            searchPlaceholder="Search procedure..."
                          >
                            {procedures.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.procedureId?.message ? (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.procedureId.message}
                      </p>
                    ) : null}
                  </div>
                ) : sourceMode === "package" ? (
                  <div className="max-w-xl">
                    <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                      Package <span className="text-red-500">*</span>
                    </Label>
                    <Controller
                      control={control}
                      name="packageId"
                      render={({ field }) => (
                        <Select
                          value={field.value ?? ""}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select package" />
                          </SelectTrigger>
                          <SelectContent
                            searchable
                            searchPlaceholder="Search package..."
                          >
                            {packages.map((item) => (
                              <SelectItem key={item.id} value={item.id}>
                                {item.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.packageId?.message ? (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.packageId.message}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <CustomPackageBuilder
                    form={customForm}
                    procedures={procedures}
                    departments={departments}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="border-b border-gray-200 px-4 py-5 dark:border-zinc-800 md:px-6">
            <div className="grid items-start gap-4 md:grid-cols-[280px_1fr] md:gap-8">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Procedure Details
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                  Optional details copied to the scheduled procedure case.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    OT / Room
                  </Label>
                  <Controller
                    control={control}
                    name="roomId"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select room" />
                        </SelectTrigger>
                        <SelectContent>
                          {rooms.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.name} ({item.type})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div>
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    Anesthesia Type
                  </Label>
                  <Controller
                    control={control}
                    name="anesthesiaType"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Catalog default" />
                        </SelectTrigger>
                        <SelectContent>
                          {SCHEDULE_PROCEDURE_ANESTHESIA_OPTIONS.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div>
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    Consent Status
                  </Label>
                  <Controller
                    control={control}
                    name="consentStatus"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Pending">Pending</SelectItem>
                          <SelectItem value="Signed">Signed</SelectItem>
                          <SelectItem value="Waived">Waived</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="md:col-span-3">
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    Special Instructions
                  </Label>
                  <Controller
                    control={control}
                    name="specialInstructions"
                    render={({ field }) => (
                      <Textarea
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        placeholder="Any notes for the procedure team..."
                        rows={3}
                      />
                    )}
                  />
                </div>
              </div>
            </div>
          </div>

          <AppointmentBookingForm
            formId={procedureBookingFormId}
            branchId={activeBranch?.id}
            currentDate={new Date()}
            schedules={schedules}
            patients={patients}
            searchPatients={searchProcedurePatients}
            layoutMode="page"
            fixedVisitType={fixedVisitType}
            hideAppointmentType
            showPaymentControls
            submitLabel="Book Procedure"
            newPatientLabel="Add new patient"
            initialValues={appointmentInitialValues}
            onSubmit={handleSubmit}
            onNewPatientClick={() => {
              /* patient is created on submit */
            }}
          />
        </div>
      </div>
    </>
  );
}

// CustomPackageBuilder + createCustomPackage moved to ./CustomPackageBuilder.tsx
// (shared with the in-consultation Add Procedure panel).
