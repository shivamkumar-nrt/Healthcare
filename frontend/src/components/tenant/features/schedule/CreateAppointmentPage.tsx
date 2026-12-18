"use client";

import { Check, Copy, ExternalLink, RefreshCw, Video, X } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  AppointmentBookingForm,
  type AppointmentFormInitialValues,
  type AppointmentFormSubmitPayload,
  type QuickBookPatient,
} from "@/components/tenant/features/schedule/AppointmentBookingForm";
import type { QuickBookDoctorSchedule } from "@/components/tenant/features/schedule/ScheduleCalendarQuickBookSidebar.helpers";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
  appointmentsService,
  type AppointmentDetail,
  type AppointmentBillingSummary,
  type CreateAppointmentPayload,
} from "@/services/appointments.service";
import { formatPhoneForInput, normalizePhoneForApi } from "@/lib/phone-format";
import {
  createPatient,
  getPatientById,
  updatePatient,
} from "@/services/patients.service";
import {
  describePatientContactFailure,
  resolvePatientContactChanges,
} from "@/components/tenant/features/schedule/appointment-patient-contact.helpers";
import { schedulesService } from "@/services/schedules.service";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { describeSameDayDoctorBookings } from "@/components/tenant/features/booking/same-day-booking.helpers";
import { lookupSameDayDoctorBookings } from "@/components/tenant/features/booking/same-day-booking.lookup";
import {
  formatDateShort,
  formatTimeLabel,
} from "@/components/tenant/features/booking/reception/reception-booking.helpers";
import {
  ensureAppointmentDoctorSchedule,
  isPermissionDeniedError,
  mapAppointmentDoctorsToQuickBook,
  mapSchedulesToQuickBook,
  normalizeAppointmentPaymentMethod,
  normalizeAppointmentTime,
  resolveAppointmentPageMetadata,
  resolveLoggedInDoctorId,
} from "./CreateAppointmentPage.helpers";

function mapVisitTypeToAppointmentType(
  visitType?: string | null,
): NonNullable<AppointmentFormInitialValues["appointmentType"]> {
  if (visitType === "Teleconsultation") {
    return "Video Consultation";
  }

  return "In-Person Visit";
}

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

function AppointmentBookingFormShimmer() {
  const sections = [
    { titleWidth: "w-32", descriptionWidth: "w-64", rows: [44] },
    { titleWidth: "w-28", descriptionWidth: "w-72", rows: [44, 44, 44] },
    { titleWidth: "w-28", descriptionWidth: "w-56", rows: [44] },
    { titleWidth: "w-36", descriptionWidth: "w-64", rows: [44, 44] },
    { titleWidth: "w-32", descriptionWidth: "w-72", rows: [44, 44, 96] },
  ];

  return (
    <div>
      {sections.map((section, index) => (
        <section
          key={`appointment-form-shimmer-${index}`}
          className={`px-4 py-5 md:px-6 ${
            index < sections.length - 1
              ? "border-b border-gray-200 dark:border-zinc-800"
              : ""
          }`}
        >
          <div className="grid items-start gap-4 md:grid-cols-[280px_1fr] md:gap-8">
            <div className="space-y-2">
              <Skeleton className={`h-4 ${section.titleWidth}`} />
              <Skeleton className={`h-3 ${section.descriptionWidth}`} />
            </div>
            <div className="space-y-3">
              {section.rows.map((rowHeight, rowIndex) => (
                <Skeleton
                  key={`appointment-form-shimmer-${index}-row-${rowIndex}`}
                  className={`w-full`}
                  style={{ height: rowHeight }}
                />
              ))}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}

export function CreateAppointmentPage() {
  const params = useParams<{ id?: string }>();
  const searchParams = useSearchParams();
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const preselectedPatientId = searchParams.get("patientId") ?? "";
  const isEdit = Boolean(id);
  const { activeBranch, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, user } = useAuth();

  const [schedules, setSchedules] = useState<QuickBookDoctorSchedule[]>([]);
  const [patients, setPatients] = useState<QuickBookPatient[]>([]);
  const [initialValues, setInitialValues] = useState<
    AppointmentFormInitialValues | undefined
  >(undefined);
  const [appointmentDetail, setAppointmentDetail] =
    useState<AppointmentDetail | null>(null);
  const appointmentFormId = "appointment-create-edit-form";
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [meetingRetrying, setMeetingRetrying] = useState(false);
  const [meetingAutoSynced, setMeetingAutoSynced] = useState(false);
  const [currentDate] = useState(() => new Date());
  /**
   * A booking held back because the patient is already booked with this doctor
   * on this date — see `lookupSameDayDoctorBookings`. Reception either goes back
   * or books it anyway; it is a warning, not a refusal.
   */
  const [duplicateBooking, setDuplicateBooking] = useState<{
    payload: AppointmentFormSubmitPayload;
    message: string;
  } | null>(null);
  const canManageAppointmentBilling = useMemo(
    () =>
      !permissionsLoading &&
      hasPermissionSlug(permissionSlugs, "tenant:finance.billing:payment"),
    [permissionSlugs, permissionsLoading],
  );
  // POST /appointments/:id/meeting/retry is guarded by opd.appointment:booking.
  const canRetryMeeting =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:opd.appointment:booking");

  const selectedBranchSchedules = useMemo(() => {
    if (!activeBranch?.id) {
      return schedules;
    }

    return schedules.filter(
      (schedule) => schedule.branchId === activeBranch.id,
    );
  }, [activeBranch?.id, schedules]);
  const lockedDoctorId = useMemo(
    () =>
      resolveLoggedInDoctorId({
        schedules: selectedBranchSchedules,
        userId: user?.id,
        roleName: user?.role?.name,
      }),
    [selectedBranchSchedules, user?.id, user?.role?.name],
  );

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        setAppointmentDetail(null);
        setMeetingAutoSynced(false);
        const loadDoctorSchedules = async (): Promise<
          QuickBookDoctorSchedule[]
        > => {
          try {
            const scheduleResponse = await schedulesService.getSchedules(
              { branchId: activeBranch?.id, archived: false },
              { page: 1, pageSize: 100 },
              { field: "createdAt", direction: "DESC" },
            );
            return mapSchedulesToQuickBook(scheduleResponse.data);
          } catch (error) {
            if (!isPermissionDeniedError(error)) {
              throw error;
            }

            const doctors = await appointmentsService.getAppointmentDoctors();
            return mapAppointmentDoctorsToQuickBook(doctors, activeBranch?.id);
          }
        };

        const [
          doctorSchedulesResult,
          patientItemsResult,
          preselectedPatientResult,
        ] = await Promise.allSettled([
          loadDoctorSchedules(),
          appointmentsService.getAppointmentPatients(undefined, 50),
          !isEdit && preselectedPatientId
            ? getPatientById(preselectedPatientId)
            : Promise.resolve(null),
        ]);
        const { doctorSchedules, patientItems, blockingError } =
          resolveAppointmentPageMetadata({
            doctorSchedulesResult,
            patientItemsResult,
          });

        if (blockingError) {
          throw blockingError;
        }

        let nextSchedules = doctorSchedules ?? [];
        let nextPatients = mapPatientsToQuickBook(patientItems ?? []);
        let nextInitialValues: AppointmentFormInitialValues | undefined =
          undefined;

        if (isEdit && id) {
          const appointment: AppointmentDetail =
            await appointmentsService.getAppointmentById(id);
          setAppointmentDetail(appointment);
          nextSchedules = ensureAppointmentDoctorSchedule(
            nextSchedules,
            appointment,
          );
          let billingSummary: AppointmentBillingSummary | null = null;
          if (canManageAppointmentBilling) {
            try {
              billingSummary =
                await appointmentsService.getAppointmentBillingSummary(id);
            } catch {
              billingSummary = null;
            }
          }
          nextInitialValues = {
            patientId: appointment.patientId,
            patientName: appointment.patientName,
            patientPhone: formatPhoneForInput(appointment.patientPhone ?? ""),
            patientEmail: appointment.patientEmail ?? "",
            appointmentType: mapVisitTypeToAppointmentType(
              appointment.visitType,
            ),
            doctorId: appointment.doctorId,
            date: appointment.appointmentDate,
            time: normalizeAppointmentTime(appointment.startTime),
            status:
              appointment.status === "cancelled"
                ? "Cancelled"
                : appointment.status === "checked_in"
                  ? "Waiting"
                  : "Scheduled",
            paymentState: billingSummary?.paymentState ?? "unpaid",
            paymentMethod:
              billingSummary?.paymentState === "paid"
                ? normalizeAppointmentPaymentMethod(
                    billingSummary.paymentMethod,
                  )
                : undefined,
            reason: appointment.reason ?? "",
            notes: appointment.notes ?? "",
          };
        }
        if (!isEdit) {
          setAppointmentDetail(null);
          if (
            preselectedPatientResult.status === "fulfilled" &&
            preselectedPatientResult.value
          ) {
            const selectedPatient = mapPatientDetailToQuickBook(
              preselectedPatientResult.value,
            );
            nextPatients = [
              selectedPatient,
              ...nextPatients.filter(
                (patient) => patient.id !== selectedPatient.id,
              ),
            ];
            nextInitialValues = {
              patientId: selectedPatient.id,
              patientName: selectedPatient.name,
              patientPhone: selectedPatient.phone,
              patientEmail: selectedPatient.email,
            };
          }
        }

        setSchedules(nextSchedules);
        setPatients(nextPatients);
        setInitialValues(nextInitialValues);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load appointment form",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [
    activeBranch?.id,
    canManageAppointmentBilling,
    id,
    isEdit,
    preselectedPatientId,
  ]);

  const searchAppointmentPatients = useCallback(
    async (query: string) =>
      mapPatientsToQuickBook(
        await appointmentsService.getAppointmentPatients(query, 10),
      ),
    [],
  );

  const handleSubmit = async (
    payload: AppointmentFormSubmitPayload,
    options: { duplicateAcknowledged?: boolean } = {},
  ) => {
    try {
      setSaving(true);

      if (!activeBranch?.id) {
        toast.error("Select a branch from the top navbar first");
        return;
      }

      const selectedSchedule = selectedBranchSchedules.find(
        (schedule) => schedule.doctorId === payload.doctorId,
      );
      if (!selectedSchedule?.departmentId) {
        toast.error("Selected doctor is unavailable for the current branch");
        return;
      }

      // Same patient, same doctor, same day: stop and ask before booking another.
      // Only for a new booking of a patient who exists — a new patient cannot
      // have one yet — and a failed lookup never stands in the way of booking.
      if (!isEdit && payload.patientId && !options.duplicateAcknowledged) {
        const existing = await lookupSameDayDoctorBookings({
          patientId: payload.patientId,
          doctorId: payload.doctorId,
          date: payload.date,
        }).catch(() => []);
        if (existing.length > 0) {
          setDuplicateBooking({
            payload,
            message: describeSameDayDoctorBookings({
              count: existing.length,
              patientName: payload.patientName,
              doctorName: selectedSchedule.doctorName,
              dateLabel: formatDateShort(payload.date),
              times: existing.map((booking) =>
                formatTimeLabel(booking.startTime),
              ),
            }),
          });
          return;
        }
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
      } else {
        /*
         * The form lets these three be edited for an existing patient too, and
         * nothing was saving them: the appointment payload carries a
         * `patientId` and no contact fields, so an edited phone number was
         * accepted, reported as saved, and gone on the next read.
         *
         * Read back before writing so an unchanged booking edit stays a single
         * request and does not need the patient-edit permission it never used
         * to.
         *
         * A failure here stops the whole save. It used to be a warning while
         * the appointment saved anyway, "Appointment updated successfully"
         * followed it and the page navigated away — so a number the server
         * refused was reported as saved and the old one came back on the next
         * view. Nothing is written after this, so what the desk is told is
         * exactly what happened.
         */
        try {
          const existing = await getPatientById(patientId);
          const changes = resolvePatientContactChanges(
            {
              fullName: existing.name ?? "",
              phone: existing.phone ?? "",
              email: existing.email ?? "",
            },
            {
              fullName: payload.patientName,
              phone: payload.patientPhone,
              email: payload.patientEmail,
            },
          );
          if (changes) {
            await updatePatient(patientId, changes);
          }
        } catch (contactError) {
          throw new Error(
            describePatientContactFailure(
              contactError instanceof Error ? contactError.message : undefined,
            ),
          );
        }
      }

      const requestPayload: CreateAppointmentPayload = {
        patientId,
        doctorId: payload.doctorId,
        departmentId: selectedSchedule.departmentId,
        branchId: activeBranch.id,
        appointmentDate: payload.date,
        startTime: payload.time,
        visitType: payload.visitType as CreateAppointmentPayload["visitType"],
        reason: payload.reason || undefined,
        notes: payload.notes || undefined,
      };

      if (isEdit && id) {
        const updated = await appointmentsService.updateAppointment(
          id,
          requestPayload,
        );
        if (canManageAppointmentBilling) {
          try {
            await appointmentsService.updateAppointmentBillingSummary(
              updated.id,
              {
                paymentState: payload.paymentState,
                paymentMethod: payload.paymentMethod,
              },
            );
          } catch (billingError) {
            toast.warning(
              billingError instanceof Error
                ? `Appointment updated. Billing update failed: ${billingError.message}`
                : "Appointment updated. Billing update failed.",
            );
          }
        }
        toast.success("Appointment updated successfully");
      } else {
        const created =
          await appointmentsService.createAppointment(requestPayload);
        if (canManageAppointmentBilling) {
          try {
            await appointmentsService.updateAppointmentBillingSummary(
              created.id,
              {
                paymentState: payload.paymentState,
                paymentMethod: payload.paymentMethod,
              },
            );
          } catch (billingError) {
            toast.warning(
              billingError instanceof Error
                ? `Appointment created. Billing update failed: ${billingError.message}`
                : "Appointment created. Billing update failed.",
            );
          }
        }
        toast.success("Appointment created successfully");
      }

      navigateTo("/opd/appointments");
    } catch (error) {
      const resolvedError =
        error instanceof Error
          ? error
          : new Error("Failed to save appointment");
      toast.error(resolvedError.message);
      throw resolvedError;
    } finally {
      setSaving(false);
    }
  };

  const handleRetryMeeting = useCallback(async () => {
    if (!id || meetingRetrying) {
      return;
    }

    try {
      setMeetingRetrying(true);
      const updated = await appointmentsService.retryAppointmentMeeting(id);
      setAppointmentDetail(updated);
      const meeting = updated.meeting;
      if (meeting?.joinUrl) {
        toast.success("Meeting link is ready");
        return;
      }
      if (meeting?.status === "failed") {
        toast.error(meeting.failureReason || "Meeting link generation failed");
        return;
      }
      toast.warning("Meeting link generation is still pending");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to generate meeting link",
      );
    } finally {
      setMeetingRetrying(false);
    }
  }, [id, meetingRetrying]);

  const handleCopyMeetingLink = async () => {
    if (!meetingJoinUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(meetingJoinUrl);
      toast.success("Meeting link copied");
    } catch {
      toast.error("Failed to copy meeting link");
    }
  };

  const meetingJoinUrl = appointmentDetail?.meeting?.joinUrl?.trim() || null;
  const meetingStatus = appointmentDetail?.meeting?.status ?? "pending";
  const showMeetingControls =
    isEdit && appointmentDetail?.visitType === "Teleconsultation";

  useEffect(() => {
    if (
      !id ||
      !canRetryMeeting ||
      !showMeetingControls ||
      meetingJoinUrl ||
      meetingRetrying ||
      meetingAutoSynced ||
      loading
    ) {
      return;
    }

    setMeetingAutoSynced(true);
    void handleRetryMeeting();
  }, [
    canRetryMeeting,
    handleRetryMeeting,
    id,
    loading,
    meetingAutoSynced,
    meetingJoinUrl,
    meetingRetrying,
    showMeetingControls,
  ]);

  return (
    <>
      <PageHeader
        title={isEdit ? "Edit Appointment" : "Book an Appointment"}
        breadcrumbs={[
          { label: "Schedule" },
          { label: "Calendar", onClick: () => navigateTo("/opd/appointments") },
          { label: isEdit ? "Edit Appointment" : "Book Appointment" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: X,
            onClick: () => navigateTo("/opd/appointments"),
            variant: "outline" as const,
          },
          {
            label: isEdit ? "Update Appointment" : "Confirm Appointment",
            icon: Check,
            onClick: () => {
              const formElement = document.getElementById(appointmentFormId);
              if (formElement instanceof HTMLFormElement) {
                formElement.requestSubmit();
              }
            },
            disabled: loading || saving,
            variant: "primary" as const,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <AlertDialog
        open={duplicateBooking !== null}
        onOpenChange={(open) => {
          if (!open) setDuplicateBooking(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Possible duplicate booking</AlertDialogTitle>
            <AlertDialogDescription>
              {duplicateBooking?.message} Book another appointment anyway?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Go back</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const pending = duplicateBooking;
                setDuplicateBooking(null);
                if (pending) {
                  // Errors are already reported by handleSubmit's own toast.
                  void handleSubmit(pending.payload, {
                    duplicateAcknowledged: true,
                  }).catch(() => undefined);
                }
              }}
            >
              Book anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          {isEdit && loading ? (
            <AppointmentBookingFormShimmer />
          ) : (
            <AppointmentBookingForm
              formId={appointmentFormId}
              branchId={activeBranch?.id}
              currentDate={currentDate}
              schedules={selectedBranchSchedules}
              patients={patients}
              searchPatients={searchAppointmentPatients}
              initialValues={initialValues}
              lockedDoctorId={!isEdit ? lockedDoctorId : undefined}
              layoutMode="page"
              showPaymentControls={canManageAppointmentBilling}
              submitLabel={
                isEdit ? "Update Appointment" : "Confirm Appointment"
              }
              newPatientLabel="Add new patient"
              onSubmit={handleSubmit}
              onNewPatientClick={() => {
                /* preserve existing UI behavior; patient gets created on submit */
              }}
            />
          )}
          {showMeetingControls && (
            <div className="border-t border-gray-200 px-4 py-4 dark:border-zinc-800 md:px-6">
              <div className="grid items-start gap-4 md:grid-cols-[280px_1fr] md:gap-8">
                <div>
                  <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
                    Video Meeting
                  </h2>
                  <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                    Meeting link for this paid video appointment.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex h-8 items-center rounded-md border border-gray-200 px-3 text-xs text-gray-700 dark:border-zinc-800 dark:text-zinc-300">
                    <Video className="mr-1.5 h-3.5 w-3.5 text-gray-400" />
                    {meetingJoinUrl
                      ? "Link ready"
                      : meetingStatus === "failed"
                        ? "Link failed"
                        : "Link not ready"}
                  </span>
                  {meetingJoinUrl && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={() =>
                        window.open(
                          meetingJoinUrl,
                          "_blank",
                          "noopener,noreferrer",
                        )
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Link
                    </Button>
                  )}
                  {meetingJoinUrl && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={handleCopyMeetingLink}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </Button>
                  )}
                  {canRetryMeeting ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={handleRetryMeeting}
                      disabled={meetingRetrying}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${meetingRetrying ? "animate-spin" : ""}`}
                      />
                      {meetingJoinUrl ? "Retry Link" : "Generate Link"}
                    </Button>
                  ) : null}
                  {meetingJoinUrl && (
                    <div className="basis-full truncate rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400">
                      {meetingJoinUrl}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
