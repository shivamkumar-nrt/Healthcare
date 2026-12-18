"use client";

import {
  CalendarClock,
  CalendarPlus,
  Eye,
  Loader2,
  Search,
  Stethoscope,
  Syringe,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { displayOptionalText } from "@/lib/display-value";
import { formatPatientAge } from "@/components/tenant/features/patients/patient-age";
import { formatPhoneForDisplay } from "@/lib/phone-format";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import { appointmentsService } from "@/services/appointments.service";
import { isEmrConsultationCandidate } from "@/components/tenant/features/patients/patient-emr-entry.helpers";
import { getPatients, type PatientListItem } from "@/services/patients.service";
import {
  ReceptionBookingWizard,
  type SelectedPatient,
} from "@/components/tenant/features/booking/ReceptionBookingWizard";
import { receptionFontClass } from "@/components/tenant/features/booking/reception/booking-fonts";
import { formatDateInputValue } from "@/components/tenant/features/booking/reception/reception-booking.helpers";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { useAuth } from "@/contexts/AuthContext";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
  SIDE_PANEL_BRAND_TITLE_CLASS,
} from "@/components/ui/sheet-styles";

interface PatientQuickSidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

const PAGE_SIZE = 25;

function getInitials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDate(value: string | null): string {
  if (!value) return "No visit yet";

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

// The rule for which visit "EMR" opens lives beside the patient feature now:
// the procedure calendar's sitting popup offers the same button, and two copies
// of "which consultation counts" would drift.
function patientQuery(patientId: string) {
  return `patientId=${encodeURIComponent(patientId)}`;
}

export function PatientQuickSidebar({
  isOpen,
  onClose,
}: PatientQuickSidebarProps) {
  const router = useRouter();
  // Reception books from here but does not open a consultation record.
  const { canOpenConsultationRecord } = useClinicalRecordAccess();
  const { can } = useAuth();
  const canBookAppointment = can("opd.appointment", "booking");
  const canScheduleProcedure = can("procedure.workflow", "create");
  const phoneCurrency = useTenantPhoneCurrency();
  const [patients, setPatients] = useState<PatientListItem[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPatients, setTotalPatients] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openingEmrPatientId, setOpeningEmrPatientId] = useState<string | null>(
    null,
  );
  // The full record opens over the current screen instead of routing, so
  // closing it returns the user exactly where they were.
  const { openPatientDetail } = usePatientDetailModal();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch]);

  // Each opening starts from the full recent list, not the last search.
  useEffect(() => {
    if (isOpen) return;
    setSearch("");
    setDebouncedSearch("");
    setPage(1);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;

    const loadPatients = async () => {
      try {
        if (page > 1) {
          setLoadingMore(true);
        } else {
          setLoading(true);
        }

        const response = await getPatients(
          { search: debouncedSearch },
          { page, pageSize: PAGE_SIZE },
          { field: "lastVisit", direction: "DESC" },
        );

        if (cancelled) return;

        setPatients((current) =>
          page === 1 ? response.data : [...current, ...response.data],
        );
        setTotalPatients(response.meta.totalItems ?? response.data.length);
        setTotalPages(response.meta.totalPages ?? 1);
      } catch {
        if (!cancelled && page === 1) {
          setPatients([]);
          setTotalPatients(0);
          setTotalPages(1);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    };

    void loadPatients();

    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, isOpen, page]);

  const hasMore = page < totalPages;

  const titleCount = useMemo(
    () => (totalPatients > 0 ? totalPatients : patients.length),
    [patients.length, totalPatients],
  );

  const handleNavigate = (url: string) => {
    router.push(url);
    onClose();
  };

  /*
   * "Book appointment" opens the same Reception Booking wizard the OPD calendar
   * does, with this patient already loaded, rather than the old create page.
   * The list closes first so the wizard is the only thing on screen.
   */
  const [bookingPatient, setBookingPatient] = useState<SelectedPatient | null>(
    null,
  );
  const openBooking = (patient: PatientListItem) => {
    setBookingPatient({
      id: patient.id,
      fullName: patient.name,
      patientNumber: patient.patientNumber,
      phone: patient.phone || null,
    });
    onClose();
  };

  const handleOpenEmr = async (patientId: string) => {
    // When the patient has no open consultation to jump into, land on their EMR
    // record (the patient detail workspace) — NOT the appointments list, which
    // is what the dedicated "Appointments" action is for.
    // The record opens in the modal, over whatever was on screen.
    const openRecord = () => {
      onClose();
      openPatientDetail(patientId);
    };
    try {
      setOpeningEmrPatientId(patientId);
      const response = await appointmentsService.getConsultationsList(
        { patientId },
        { page: 1, pageSize: 10 },
        { field: "appointmentDate", direction: "DESC" },
      );
      const latestConsultation =
        response.data.find((item) => isEmrConsultationCandidate(item.status)) ??
        null;

      if (latestConsultation) {
        handleNavigate(`/opd/consultations/${latestConsultation.id}/start`);
      } else {
        openRecord();
      }
    } catch {
      openRecord();
    } finally {
      setOpeningEmrPatientId(null);
    }
  };

  const renderAction = (
    label: string,
    icon: ReactNode,
    onClick: () => void,
    disabled = false,
  ) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
          className="h-7 w-7 text-gray-500 hover:bg-gray-200 hover:text-[var(--brand-primary)] dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-[var(--brand-primary)]"
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 cursor-pointer bg-black/20 dark:bg-black/40"
          onClick={onClose}
        />
      )}

      <div
        className={`fixed right-0 top-0 z-50 h-full w-full transform border-l border-gray-200 bg-white transition-transform duration-300 ease-in-out dark:border-zinc-800 dark:bg-black md:w-[420px] ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className={SIDE_PANEL_BRAND_HEADER_CLASS}>
          <div className="flex items-center gap-3">
            <UserRound className="h-5 w-5 text-white/90" />
            <h2 className={SIDE_PANEL_BRAND_TITLE_CLASS}>
              Patients
            </h2>
            {titleCount > 0 && (
              <Badge className={`flex h-5 min-w-[20px] items-center justify-center px-1.5 text-[var(--brand-primary)] hover:bg-white ${SHEET_BRAND_HEADER_CHIP_CLASS}`}>
                {titleCount}
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="border-b border-gray-200 p-4 dark:border-zinc-800">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search patients by name, phone or ID"
              className="h-9 pl-9 text-sm"
            />
          </div>
        </div>

        <TooltipProvider>
          <ScrollArea className="h-[calc(100vh-129px)]">
            {loading ? (
              <div className="flex items-center justify-center py-16 text-sm text-gray-500 dark:text-zinc-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading patients...
              </div>
            ) : patients.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-16">
                <UserRound className="mb-3 h-12 w-12 text-gray-300 dark:text-zinc-700" />
                <p className="mb-1 text-sm font-medium text-gray-900 dark:text-white">
                  No patients found
                </p>
                <p className="text-center text-sm text-gray-500 dark:text-zinc-500">
                  Try another search term
                </p>
              </div>
            ) : (
              <div className="divide-y divide-gray-200 border-y border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
                {patients.map((patient) => {
                  const query = patientQuery(patient.id);

                  return (
                    <div
                      key={patient.id}
                      className="px-4 py-4 transition-colors hover:bg-gray-50 dark:hover:bg-zinc-900"
                    >
                      <div className="flex items-start gap-3">
                        <button
                          onClick={() =>
                            openPatientDetail(patient.id, patient.name)
                          }
                          className="flex min-w-0 flex-1 items-start gap-3 text-left"
                        >
                          <Avatar className="h-9 w-9 shrink-0">
                            {patient.avatarUrl ? (
                              <AvatarImage
                                src={patient.avatarUrl}
                                alt={patient.name}
                                className="object-cover"
                              />
                            ) : null}
                            <AvatarFallback
                              className="text-xs text-white"
                              style={{
                                backgroundColor: "var(--brand-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {getInitials(patient.name)}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h3 className="truncate text-sm font-semibold text-gray-900 transition-colors hover:text-[var(--brand-primary)] dark:text-white">
                                {patient.name}
                              </h3>
                              <Badge
                                variant="outline"
                                className={`shrink-0 rounded-md px-1.5 py-0 text-[0.625rem] ${
                                  patient.status === "Active"
                                    ? "border-green-200 bg-green-500/10 text-green-600 dark:border-green-800 dark:text-green-400"
                                    : "border-gray-200 text-gray-500 dark:border-zinc-700 dark:text-zinc-400"
                                }`}
                              >
                                {patient.status}
                              </Badge>
                            </div>
                            <p className="mt-0.5 truncate text-xs text-gray-500 dark:text-zinc-500">
                              Patient #
                              {displayOptionalText(patient.patientNumber)} -{" "}
                              {displayOptionalText(patient.gender)},{" "}
                              {formatPatientAge(patient.age, "—", {
                                dateOfBirth: patient.dateOfBirth,
                              })}
                            </p>
                            <p className="mt-1 truncate text-xs text-gray-500 dark:text-zinc-500">
                              {formatPhoneForDisplay(
                                patient.phone,
                                phoneCurrency,
                              ) || "No phone"}{" "}
                              - {patient.totalVisits} visit
                              {patient.totalVisits === 1 ? "" : "s"}
                            </p>
                            <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-600">
                              Last visit: {formatDate(patient.lastVisit)}
                            </p>
                          </div>
                        </button>
                      </div>

                      <div className="mt-3 flex items-center gap-1 pl-12">
                        {renderAction(
                          "View full detail",
                          <Eye className="h-3.5 w-3.5" />,
                          () => openPatientDetail(patient.id, patient.name),
                        )}
                        {renderAction(
                          "Appointments",
                          <CalendarClock className="h-3.5 w-3.5" />,
                          () => handleNavigate("/opd/appointments"),
                        )}
                        {canBookAppointment
                          ? renderAction(
                              "Book appointment",
                              <CalendarPlus className="h-3.5 w-3.5" />,
                              () => openBooking(patient),
                            )
                          : null}
                        {canOpenConsultationRecord
                          ? renderAction(
                              "Go to EMR",
                              openingEmrPatientId === patient.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Stethoscope className="h-3.5 w-3.5" />
                              ),
                              () => void handleOpenEmr(patient.id),
                              openingEmrPatientId === patient.id,
                            )
                          : null}
                        {canScheduleProcedure
                          ? renderAction(
                              "Procedure",
                              <Syringe className="h-3.5 w-3.5" />,
                              () =>
                                handleNavigate(
                                  `/procedures/schedule/new?${query}`,
                                ),
                            )
                          : null}
                      </div>
                    </div>
                  );
                })}

                {hasMore && (
                  <div className="px-4 py-3 text-center">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPage((current) => current + 1)}
                      disabled={loadingMore}
                    >
                      {loadingMore && (
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                      )}
                      Load more
                    </Button>
                  </div>
                )}
              </div>
            )}
          </ScrollArea>
        </TooltipProvider>
      </div>

      {/* Drawn as the OPD dashboard draws it, so the wizard looks the same from
          every way in. */}
      <Dialog
        open={bookingPatient !== null}
        onOpenChange={(open) => {
          if (!open) setBookingPatient(null);
        }}
      >
        <DialogContent
          showCloseButton={false}
          className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-hidden p-0`}
        >
          <DialogTitle className="sr-only">Reception Booking</DialogTitle>
          <DialogDescription className="sr-only">
            Book a consultation and/or a procedure in one visit.
          </DialogDescription>
          {bookingPatient ? (
            <ReceptionBookingWizard
              fontVariableClass={receptionFontClass}
              onClose={() => setBookingPatient(null)}
              prefill={{
                date: formatDateInputValue(new Date()),
                patient: bookingPatient,
              }}
              onBooked={(result) => {
                setBookingPatient(null);
                // Next stop is the grid, opened on the day just booked.
                const bookedDate = (
                  result?.consult?.appointmentDate ??
                  result?.procedure?.scheduledDate ??
                  ""
                ).slice(0, 10);
                router.push(
                  bookedDate
                    ? `/opd/appointments?date=${bookedDate}`
                    : "/opd/appointments",
                );
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
