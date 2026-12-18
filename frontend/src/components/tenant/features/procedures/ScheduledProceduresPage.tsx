"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ExternalLink,
  Eye,
  FileText,
  MoreHorizontal,
  Plus,
  Search,
  Syringe,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useCalendarQuickStatus } from "@/components/tenant/features/calendar/useCalendarQuickStatus";
import {
  ReceptionBookingWizard,
  type ReceptionBookingPrefill,
} from "@/components/tenant/features/booking/ReceptionBookingWizard";
import { getPatientById } from "@/services/patients.service";
import { receptionFontClass } from "@/components/tenant/features/booking/reception/booking-fonts";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  MODAL_WIDE_SIZE_CLASS,
} from "@/components/ui/dialog";
import type {
  ProcedureCalendarSlotContext,
  ProcedureCalendarStaff,
} from "@/components/tenant/features/procedures/procedure-calendar.helpers";
import {
  ProcedureRecordPage,
  type ProcedureRecordEntry,
} from "@/components/tenant/features/procedures/ProcedureRecordPage";
import { ViewScheduledProcedurePage } from "@/components/tenant/features/procedures/ViewScheduledProcedurePage";
import { ProcedureBookingModal } from "@/components/tenant/features/procedures/ProcedureBookingModal";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { useAuth } from "@/contexts/AuthContext";
import { ProcedureSearchDialog } from "@/components/tenant/features/procedures/ProcedureSearchDialog";
import { PROCEDURE_STATUS_DOTS } from "@/components/tenant/features/procedures/procedure-calendar.helpers";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { departmentsService } from "@/services/departments.service";
import { bookingService } from "@/services/booking.service";
import {
  procedureWorkflowService,
  type ProcedureScheduledCase,
} from "@/services/procedure-workflow.service";
import { ModalBottomSpacer } from "@/components/tenant/dashboard/components/ModalCloseBar";
import { ModalHeaderBand } from "./ModalHeaderBand";
import { ProcedureScheduleCalendar } from "./ProcedureScheduleCalendar";
import {
  describeProcedureMove,
  isSameProcedureSlot,
  canMoveToStaffLane,
  type ProcedureMoveTarget,
} from "./procedure-drag.helpers";
import { PROCEDURE_WEEK_DAY_COUNT } from "./procedure-calendar.helpers";
import {
  getLocalProcedureDateString,
  getProcedurePatientPhone,
} from "./procedure-calendar.helpers";
import { displayRef } from "@/lib/display-ref";

// The same `--cal-status-*` colours Settings › Appearance sets, so the list
// matches the calendar and follows whatever the clinic chose.
const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Scheduled: { color: "var(--cal-status-scheduled)", bg: "color-mix(in srgb, var(--cal-status-scheduled) 12%, transparent)" },
  "Pre-Op": { color: "var(--cal-status-pre-op)", bg: "color-mix(in srgb, var(--cal-status-pre-op) 12%, transparent)" },
  Engaged: { color: "var(--cal-status-engaged)", bg: "color-mix(in srgb, var(--cal-status-engaged) 12%, transparent)" },
  Cancelled: { color: "var(--cal-status-cancelled)", bg: "color-mix(in srgb, var(--cal-status-cancelled) 12%, transparent)" },
  "Not Available": { color: "var(--cal-status-not-available)", bg: "color-mix(in srgb, var(--cal-status-not-available) 12%, transparent)" },
  "Checked Out": { color: "var(--cal-status-checked-out)", bg: "color-mix(in srgb, var(--cal-status-checked-out) 12%, transparent)" },
};

/** A sitting dropped before it happened does not count toward the day's load. */
function isDroppedProcedure(status: string): boolean {
  return status === "Cancelled" || status === "Not Available";
}

const CONSENT_COLORS: Record<string, { color: string; bg: string }> = {
  Signed: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Pending: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Waived: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

type DepartmentOption = {
  id: string;
  name: string;
};


function formatDate(value: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function toText(value: unknown, fallback = "") {
  return typeof value === "string" && value.trim() ? value : fallback;
}

function getInitials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}


function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

type ScheduledProceduresView = "calendar" | "list";

/**
 * Calendar / list, in the segmented style the calendar toolbar already uses for
 * Day-Week and Room-Doctor.
 *
 * The list used to be a sidebar tab of its own ("Schedule"), which meant two
 * tabs onto one screen and a menu one heavier than it needed to be. The two
 * views answer different questions — the calendar shows a chosen day, the list
 * searches every booking — so both are kept; only the way between them moved.
 */
function ScheduledProceduresViewToggle({
  view,
  onChange,
}: {
  view: ScheduledProceduresView;
  onChange: (next: ScheduledProceduresView) => void;
}) {
  return (
    <div className="flex items-center bg-gray-100 dark:bg-zinc-900 rounded-md p-0.5 border border-gray-200 dark:border-zinc-800">
      {(["calendar", "list"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          className={`px-2 py-0.5 rounded text-[0.6875rem] transition-colors cursor-pointer ${
            view === mode
              ? "text-white"
              : "text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
          }`}
          style={
            view === mode
              ? { backgroundColor: "var(--brand-primary)", fontWeight: 600 }
              : undefined
          }
          onClick={() => onChange(mode)}
          title={
            mode === "calendar"
              ? "Day and week calendar"
              : "Searchable list of every booking"
          }
        >
          {mode === "calendar" ? "Calendar" : "List"}
        </button>
      ))}
    </div>
  );
}

export function ScheduledProceduresPage({
  view = "calendar",
  /**
   * A screen to open immediately, for the URLs that used to be pages of their
   * own — booking a procedure, and one booking's full record. They open over
   * the calendar now, so those addresses land where every other route to them
   * lands rather than on a bare form.
   */
  initialScreen,
}: {
  view?: ScheduledProceduresView;
  initialScreen?: { kind: "book" } | { kind: "case"; id: string };
}) {
  const searchParams = useSearchParams();
  const procedureBookingId = searchParams.get("procedureBookingId") ?? "";
  /*
   * The route decides where you land; the toggle decides where you stay.
   *
   * A booking that was just made is the exception: the calendar shows one day
   * and the booking is often on another, so arriving with `procedureBookingId`
   * would land on a day with nothing on it. The list is not date-scoped, so it
   * is what a "you just booked this" return should open.
   */
  const [viewMode, setViewMode] = useState<ScheduledProceduresView>(
    procedureBookingId ? "list" : view,
  );

  /**
   * Changing a booking's status straight from the calendar, as OPD does.
   *
   * The interaction — the undo window, the progress bar, ignoring a repeat of
   * the status already set — is shared rather than reimplemented, so the two
   * calendars cannot drift into behaving almost-but-not-quite the same.
   *
   * `requiresReason` is false for every status today: the status endpoint
   * accepts `status` and `consentStatus` and has nowhere to put a reason, so
   * asking for one would be theatre. OPD captures a cancellation reason because
   * its API stores one; matching that here needs a column first.
   */
  /**
   * Booking from the calendar, in the calendar.
   *
   * The + used to navigate to `/procedures/schedule/new`, which threw away the
   * grid, the day being looked at and the slot that was clicked. OPD books in a
   * dialog over the calendar and comes straight back to it, and this is that
   * same wizard — not a copy of it. It already books a consultation and/or a
   * procedure in one visit, so reception gets one flow rather than two that
   * behave almost alike.
   *
   * Opened with the slot's own date, time and provider, so clicking 11:30 in
   * Dr Rao's column means 11:30 in Dr Rao's column.
   */
  const [bookingPrefill, setBookingPrefill] =
    useState<ReceptionBookingPrefill | null>(() => {
      if (initialScreen?.kind !== "book") return null;
      // "Book" on Procedure Master > Packages links here with the package
      // (`type=package&id=`): the booking opens on it (QA A230).
      const packageId =
        searchParams.get("type") === "package" ? searchParams.get("id") : null;
      return packageId ? { procedurePackageId: packageId } : {};
    });
  /*
   * The Procedure action on a patient card links here with `patientId`: open
   * the booking on that patient, not on an empty search. If the patient cannot
   * be read, the empty search is still a working way in.
   */
  const prefillPatientId =
    initialScreen?.kind === "book" ? searchParams.get("patientId") : null;
  useEffect(() => {
    if (!prefillPatientId) return;
    let cancelled = false;
    getPatientById(prefillPatientId)
      .then((patient) => {
        if (cancelled) return;
        setBookingPrefill((current) =>
          current
            ? {
                ...current,
                patient: {
                  id: patient.id,
                  fullName: patient.name,
                  patientNumber: patient.patientNumber,
                  phone: patient.phone || null,
                },
              }
            : current,
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [prefillPatientId]);
  /**
   * The whole procedure flow happens over the calendar now.
   *
   * Booking, the full detail, and writing up the sitting were three full-page
   * navigations away from the grid. Each one lost the day being looked at and
   * made coming back a separate act, which is not how the OPD calendar works —
   * there, everything a booking needs is a dialog over the day you are already
   * on. The routes stay for deep links and for anything still pointing at them.
   */
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [detailCaseId, setDetailCaseId] = useState<string | null>(
    initialScreen?.kind === "case" ? initialScreen.id : null,
  );
  const [recordEntry, setRecordEntry] = useState<ProcedureRecordEntry | null>(
    null,
  );

  const quickStatus = useCalendarQuickStatus<ProcedureScheduledCase["status"]>({
    commit: async ({ id, status }) => {
      await procedureWorkflowService.updateScheduledCaseStatus(id, { status });
    },
    statusDotClass: (status) => PROCEDURE_STATUS_DOTS[status] ?? "bg-gray-400",
    requiresReason: () => false,
    onCommitted: (id, status) => {
      const applyStatus = (rows: ProcedureScheduledCase[]) =>
        rows.map((row) => (row.id === id ? { ...row, status } : row));
      setRows(applyStatus);
      setCalendarRows(applyStatus);
    },
  });
  const {
    activeBranch,
    availableBranches,
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
  } = useTenantDashboardContext();
  // Reception books and moves sittings here but does not write them up, so the
  // record is offered only to a role that may open it.
  const { canOpenProcedureRecord } = useClinicalRecordAccess();
  const { can } = useAuth();
  // POST /booking/visits takes either permission; the wizard books both kinds.
  const canBookVisit =
    can("opd.appointment", "booking") || can("procedure.workflow", "create");
  const canUpdateCase = can("procedure.workflow", "update");
  const canChangeCaseStatus = can("procedure.workflow", "status");

  /*
   * The branch this calendar is looking at.
   *
   * The header's switcher scopes the whole app; this one scopes only the grid,
   * its sidebar, the rooms it draws columns for and anything booked or searched
   * from them — so a receptionist can read or book another site's theatre list
   * without moving every other screen off the branch they were on. Exactly what
   * the appointments calendar does, and it lives on this page rather than in the
   * calendar component because this page owns every fetch behind that grid.
   *
   * Null means "whatever the header is on", which is the state this starts in
   * and returns to. Holding the override rather than a copy of the resolved
   * branch is what keeps the two from drifting: there is no second value to
   * re-sync, so a late-arriving branch list cannot overwrite a choice someone
   * has already made, and "following the header" is a fact rather than a
   * coincidence of two ids happening to match.
   */
  const [branchOverrideId, setBranchOverrideId] = useState<string | null>(null);
  useEffect(() => {
    // The header moved, so it wins: it is the primary control, and an override
    // that outlived the choice it was made against is a calendar quietly
    // showing a site nobody selected.
    setBranchOverrideId(null);
  }, [activeBranch?.id]);
  const calendarBranch = useMemo(
    () =>
      (branchOverrideId
        ? availableBranches.find((branch) => branch.id === branchOverrideId)
        : null) ?? activeBranch,
    [activeBranch, availableBranches, branchOverrideId],
  );

  const [calendarStaff, setCalendarStaff] = useState<ProcedureCalendarStaff[]>(
    [],
  );

  /**
   * Booking, from wherever it was started.
   *
   * Opened with the slot's own date, time and provider, so clicking 11:30 in
   * Dr Rao's column means 11:30 in Dr Rao's column — and on the branch the
   * calendar is showing rather than the one in the header, since those differ
   * the moment someone points this screen at another site.
   */
  const openBooking = useCallback(
    (slot?: ProcedureCalendarSlotContext) => {
      // A person's column opens a procedure for them at that time.
      const person = slot?.doctorId
        ? calendarStaff.find((entry) => entry.id === slot.doctorId)
        : undefined;
      setBookingPrefill({
        branchId: calendarBranch?.id,
        ...(slot?.date ? { date: slot.date } : {}),
        ...(slot?.time ? { time: slot.time } : {}),
        ...(person
          ? { procedureStaff: { id: person.id, role: person.role } }
          : slot?.doctorId
            ? { doctorId: slot.doctorId }
            : {}),
      });
    },
    [calendarBranch?.id, calendarStaff],
  );

  /*
   * When one of these screens was reached by its own URL, closing it has to put
   * the address bar back on the calendar — otherwise the URL still names a
   * screen that is no longer open, and a refresh reopens what was just closed.
   * Reached from the calendar itself, there is nothing to undo.
   */
  const returnToCalendar = useCallback(() => {
    if (initialScreen) {
      navigateTo("/procedures/scheduled", { replace: true });
    }
  }, [initialScreen, navigateTo]);

  const [rows, setRows] = useState<ProcedureScheduledCase[]>([]);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  /**
   * Day or week, held here rather than inside the calendar because the fetch
   * is here: a week has to ask for seven days of sittings, and while this
   * state sat in the child the toggle could only ever change the arrow step.
   */
  const [calendarRange, setCalendarRange] = useState<"day" | "week">("day");
  const calendarDateKey = useMemo(
    () => getLocalProcedureDateString(calendarDate),
    [calendarDate],
  );
  /** The last day the week covers; the same day again when showing one. */
  const calendarDateToKey = useMemo(() => {
    if (calendarRange === "day") {
      return calendarDateKey;
    }
    const end = new Date(calendarDate);
    end.setDate(end.getDate() + PROCEDURE_WEEK_DAY_COUNT - 1);
    return getLocalProcedureDateString(end);
  }, [calendarDate, calendarDateKey, calendarRange]);
  const [calendarRows, setCalendarRows] = useState<ProcedureScheduledCase[]>(
    [],
  );
  const [calendarTotalRows, setCalendarTotalRows] = useState(0);
  const [calendarLoading, setCalendarLoading] = useState(false);
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [quickViewItem, setQuickViewItem] =
    useState<ProcedureScheduledCase | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [
    debouncedSearch,
    departmentFilter,
    procedureBookingId,
    statusFilter,
    sorting,
  ]);

  const loadDepartments = useCallback(async () => {
    try {
      const response = await departmentsService.getDepartmentOptions();
      setDepartments(
        response.map((department) => ({
          id: department.id,
          name: department.name,
        })),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load departments",
      );
    }
  }, []);

  // The columns: the branch's Aesthetic Consultants and therapists, since
  // sittings are booked against people instead of rooms (02-11-2026).
  // Scoped to the calendar's branch, so a grid pointed at another site shows
  // that site's people.
  const loadCalendarStaff = useCallback(async () => {
    try {
      const [consultants, therapists] = await Promise.all([
        bookingService.listProviders({
          type: "aesthetic-consultant",
          branchId: calendarBranch?.id,
        }),
        bookingService.listProviders({
          type: "therapist",
          branchId: calendarBranch?.id,
        }),
      ]);
      setCalendarStaff([
        ...consultants.map((person) => ({
          id: person.id,
          name: person.fullName,
          role: "consultant" as const,
        })),
        ...therapists.map((person) => ({
          id: person.id,
          name: person.fullName,
          role: "therapist" as const,
        })),
      ]);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load therapists and consultants",
      );
    }
  }, [calendarBranch?.id]);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const response = await procedureWorkflowService.listScheduledCases({
        search: debouncedSearch,
        status: statusFilter,
        departmentId: departmentFilter,
        procedureBookingId,
        page: currentPage,
        limit: pageSize,
        sortBy: sorting[0]
          ? `${sorting[0].id}:${sorting[0].desc ? "DESC" : "ASC"}`
          : "createdAt:DESC",
      });
      setRows(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load scheduled procedures",
      );
    } finally {
      setLoading(false);
    }
  }, [
    currentPage,
    debouncedSearch,
    departmentFilter,
    pageSize,
    procedureBookingId,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadCalendar = useCallback(async () => {
    if (viewMode !== "calendar") {
      return;
    }

    try {
      setCalendarLoading(true);
      const response = await procedureWorkflowService.listScheduledCases({
        search: debouncedSearch,
        status: statusFilter,
        departmentId: departmentFilter,
        procedureBookingId,
        branchId: calendarBranch?.id,
        // A week asks for a range; a day asks for the one date, which is the
        // cheaper query and the overwhelmingly common one.
        ...(calendarRange === "week"
          ? {
              scheduledDateFrom: calendarDateKey,
              scheduledDateTo: calendarDateToKey,
            }
          : { scheduledDate: calendarDateKey }),
        page: 1,
        limit: 100,
        sortBy: "scheduledTime:ASC",
      });
      setCalendarRows(response.data);
      setCalendarTotalRows(response.meta.totalItems ?? response.data.length);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load procedure calendar",
      );
      setCalendarRows([]);
      setCalendarTotalRows(0);
    } finally {
      setCalendarLoading(false);
    }
  }, [
    calendarBranch?.id,
    calendarDateKey,
    calendarDateToKey,
    calendarRange,
    debouncedSearch,
    departmentFilter,
    procedureBookingId,
    statusFilter,
    viewMode,
  ]);

  useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  useEffect(() => {
    void loadCalendarStaff();
  }, [loadCalendarStaff]);

  const handleQuickView = useCallback((item: ProcedureScheduledCase) => {
    setQuickViewItem(item);
    setIsQuickViewOpen(true);
  }, []);

  /*
   * Dialogs opened from the quick view stack over it, and closing one goes back
   * to it rather than to the calendar. What was opened may have changed the
   * sitting — the full detail, the record — so the quick view is re-read on the
   * way back; its form re-seeds from the item, and a Save there would otherwise
   * put the stale values back over what was just changed.
   */
  const refreshQuickView = useCallback(() => {
    const id = quickViewItem?.id;
    if (!isQuickViewOpen || !id) {
      return;
    }
    void procedureWorkflowService
      .getScheduledCaseById(id)
      .then((fresh) => {
        setQuickViewItem((current) =>
          current?.id === id ? fresh : current,
        );
      })
      .catch(() => {
        // The sitting may be gone (cancelled and purged); the calendar reload
        // that runs alongside shows that, so the quick view simply closes.
        setIsQuickViewOpen(false);
      });
  }, [isQuickViewOpen, quickViewItem?.id]);

  /**
   * A card dropped on an empty slot: the same edit as the booking dialog's
   * date, time and room, expressed once.
   *
   * Nothing moves optimistically, so there is nothing to roll back — on a
   * refusal the card is still where it was and the toast says why. The common
   * refusal is a room already reserved for that window, which only the server
   * can answer, so it is left to answer it rather than guessed at here.
   */
  const handleMoveProcedure = useCallback(
    async (item: ProcedureScheduledCase, target: ProcedureMoveTarget) => {
      // Dropping a card back where it came from is how a drag is abandoned. It
      // must not spend a request or claim the day changed.
      if (isSameProcedureSlot(item, target)) {
        return;
      }
      // A drag changes the time, not who does it: that is the booking's job.
      if (!canMoveToStaffLane(item, target.staffId)) {
        toast.error(
          "A sitting moves only within its own therapist's or consultant's column. Open the booking to change who does it.",
        );
        return;
      }

      try {
        await procedureWorkflowService.rescheduleScheduledCase(item.id, {
          scheduledDate: target.dateKey,
          scheduledTime: target.startTime,
          // Absent leaves the room as it is; only an explicit room or null
          // changes it.
          ...(target.roomId !== undefined ? { roomId: target.roomId } : {}),
        });
        toast.success(
          describeProcedureMove({
            patientName: item.patientName,
            roomLabel: null,
            timeLabel: target.startTime,
            movedRoom: false,
          }),
        );
        await loadCalendar();
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not move the procedure",
        );
      }
    },
    [loadCalendar],
  );

  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const weekStart = new Date();
    weekStart.setDate(weekStart.getDate() - weekStart.getDay() + 1);
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekStart.getDate() + 6);
    const weekStartText = weekStart.toISOString().slice(0, 10);
    const weekEndText = weekEnd.toISOString().slice(0, 10);

    return {
      todayProcs: rows.filter(
        (item) => item.scheduledDate === today && !isDroppedProcedure(item.status),
      ).length,
      thisWeek: rows.filter(
        (item) =>
          item.scheduledDate >= weekStartText &&
          item.scheduledDate <= weekEndText &&
          !isDroppedProcedure(item.status),
      ).length,
      engaged: rows.filter((item) => item.status === "Engaged").length,
      checkedOutToday: rows.filter(
        (item) => item.scheduledDate === today && item.status === "Checked Out",
      ).length,
    };
  }, [rows]);

  const columns: ColumnDef<ProcedureScheduledCase>[] = useMemo(
    () => [
      {
        accessorKey: "procedureName",
        header: "Procedure",
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div>
              <button
                onClick={(event) => {
                  event.stopPropagation();
                  setDetailCaseId(item.id);
                }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {item.procedureName}
              </button>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 font-mono">
                  {displayRef(item.procedureCode, item.id)}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <Avatar className="w-8 h-8">
              <AvatarFallback className="text-[0.625rem] bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300">
                {getInitials(row.original.patientName)}
              </AvatarFallback>
            </Avatar>
            <div>
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                {row.original.patientName}
              </p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {row.original.patientNumber}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "doctorName",
        header: "Doctor",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {row.original.doctorName}
          </span>
        ),
      },
      {
        accessorKey: "scheduledDate",
        header: "Date & Time",
        cell: ({ row }) => (
          <div>
            <p className="text-xs text-gray-900 dark:text-white whitespace-nowrap">
              {formatDate(row.original.scheduledDate)}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {row.original.scheduledTime}
            </p>
          </div>
        ),
        enableSorting: true,
      },
      {
        accessorKey: "roomLabel",
        header: "OT / Room",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">
            {toText(row.original.roomLabel, "Unassigned")}
          </span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const style =
            STATUS_COLORS[row.original.status] ?? STATUS_COLORS.Scheduled;
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 px-2"
              style={{
                backgroundColor: style.bg,
                color: style.color,
                fontWeight: 500,
              }}
            >
              {row.original.status}
            </Badge>
          );
        },
      },
      {
        accessorKey: "consentStatus",
        header: "Consent",
        cell: ({ row }) => {
          const style =
            CONSENT_COLORS[row.original.consentStatus] ??
            CONSENT_COLORS.Pending;
          return (
            <Badge
              variant="outline"
              className="text-[0.625rem] border-0 px-1.5"
              style={{
                backgroundColor: style.bg,
                color: style.color,
                fontWeight: 500,
              }}
            >
              {row.original.consentStatus}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => handleQuickView(row.original)}>
                <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  setDetailCaseId(row.original.id)
                }
              >
                <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
              </DropdownMenuItem>
              {canChangeCaseStatus ? (
                <DropdownMenuItem
                  onClick={() =>
                    setDetailCaseId(row.original.id)
                  }
                >
                  <FileText className="w-3.5 h-3.5 mr-2" /> Update Consent
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [handleQuickView, navigateTo, canChangeCaseStatus],
  );

  return (
    <>
      {viewMode === "calendar" ? (
        <ProcedureScheduleCalendar
          items={calendarRows}
          staff={calendarStaff}
          loading={calendarLoading}
          totalItems={calendarTotalRows}
          selectedDate={calendarDate}
          onDateChange={setCalendarDate}
          calendarRange={calendarRange}
          onCalendarRangeChange={setCalendarRange}
          onQuickView={handleQuickView}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          pendingStatus={quickStatus.pending}
          onSearch={() => setIsSearchOpen(true)}
          onMoveProcedure={
            canUpdateCase
              ? (item, target) => {
                  void handleMoveProcedure(item, target);
                }
              : undefined
          }
          onRequestStatus={
            canChangeCaseStatus
              ? (item, status) =>
                  quickStatus.requestStatusChange({
                    id: item.id,
                    status,
                    label: `${item.patientName} — ${item.procedureName}`,
                    currentStatus: item.status,
                  })
              : undefined
          }
          onScheduleProcedure={openBooking}
          onPaymentCollected={() => void loadCalendar()}
          /*
            Open writes the sitting up rather than describing it.
            It used to open the read-only detail, which is a screen the desk
            reads and then closes; what they actually open a booking to do is
            record it. The detail is still one click away — the card opens the
            booking modal, which offers it — so nothing was taken away.
          */
          onOpenRecord={
            canOpenProcedureRecord
              ? (item) =>
                  setRecordEntry({
                    patientId: item.patientId,
                    step: "record",
                    scheduledCaseId: item.id,
                    patientName: item.patientName,
                    procedureName: item.procedureName,
                    doctorId: item.doctorId,
                    date: item.scheduledDate,
                  })
              : undefined
          }
          // Scopes this calendar alone; the header still scopes the app.
          branches={availableBranches}
          calendarBranchId={calendarBranch?.id ?? null}
          headerBranchId={activeBranch?.id ?? null}
          onCalendarBranchChange={setBranchOverrideId}
        />
      ) : (
        <>
          <PageHeader
            title="Scheduled Procedures"
            breadcrumbs={[
              {
                label: "Procedures",
                onClick: () => navigateTo("/procedures/scheduled"),
              },
              { label: "Calendar" },
            ]}
            actions={[
              ...(canBookVisit
                ? [
                    {
                      label: "Schedule Procedure",
                      icon: Plus,
                      onClick: () => openBooking(),
                      variant: "primary" as const,
                    },
                  ]
                : []),
            ]}
            layout="breadcrumb-left"
            isPinned={isHeaderPinned}
            onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
            filterPanel={
              <Card className="p-4">
                <div className="flex flex-col md:flex-row gap-3">
                  <div className="flex items-center shrink-0">
                    <ScheduledProceduresViewToggle
                      view={viewMode}
                      onChange={setViewMode}
                    />
                  </div>
                  <div className="flex-1 relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input
                      placeholder="Search patient, procedure, doctor..."
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      className="pl-9 h-9 text-sm"
                    />
                  </div>
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      {Object.keys(STATUS_COLORS).map((status) => (
                        <SelectItem key={status} value={status}>
                          {status}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={departmentFilter}
                    onValueChange={setDepartmentFilter}
                  >
                    <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
                      <SelectValue placeholder="Department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Departments</SelectItem>
                      {departments.map((department) => (
                        <SelectItem key={department.id} value={department.id}>
                          {department.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </Card>
            }
          />

          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard
                label="Today's Procedures"
                value={stats.todayProcs.toString()}
                color="var(--brand-primary)"
              />
              <StatCard label="This Week" value={stats.thisWeek.toString()} />
              <StatCard
                label="Engaged"
                value={stats.engaged.toString()}
                color="var(--cal-status-engaged)"
              />
              <StatCard
                label="Checked Out Today"
                value={stats.checkedOutToday.toString()}
                color="var(--cal-status-checked-out)"
              />
            </div>

            <DataTable
              columns={columns}
              data={rows}
              loading={loading}
              loadingText="Refreshing scheduled procedures..."
              manualPagination
              manualSorting
              pageIndex={currentPage - 1}
              pageSize={pageSize}
              pageCount={totalPages}
              totalRows={totalRows}
              onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
              onPageSizeChange={(size) => setPageSize(size)}
              onSortingChange={setSorting}
              onRowClick={handleQuickView}
              mobileCard={(item) => {
                const style =
                  STATUS_COLORS[item.status] ?? STATUS_COLORS.Scheduled;
                return (
                  <Card className="p-3" onClick={() => handleQuickView(item)}>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <Badge
                            variant="outline"
                            className="text-[0.625rem] border-0 px-1.5 py-0"
                            style={{
                              backgroundColor: style.bg,
                              color: style.color,
                              fontWeight: 500,
                            }}
                          >
                            {item.status}
                          </Badge>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 font-mono">
                            {displayRef(item.procedureCode, item.id)}
                          </span>
                        </div>
                        <p
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {item.procedureName}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                          {item.patientName}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                          {item.doctorName} · {formatDate(item.scheduledDate)}{" "}
                          {item.scheduledTime}
                        </p>
                      </div>
                    </div>
                  </Card>
                );
              }}
              emptyState={
                <div className="text-center py-12">
                  <Syringe className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    No scheduled procedures found
                  </p>
                </div>
              }
            />
          </div>
        </>
      )}

      {/* Opening a booking is the OPD appointment popup, in procedure
          vocabulary: a compact edit form over the calendar, not a read-only
          panel beside it. Every row saves without leaving the day in view. */}
      <Dialog open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <DialogContent
        /* Closing is a deliberate act here, as it is in every other
           procedure dialog: a stray click on the calendar behind must not
           discard what is on screen. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        /* The band carries its own close; the built-in one is positioned
           `absolute top-4 right-4` with no stacking context and would sit on
           the gradient as a dark smudge. */
        showCloseButton={false}
        className="flex max-h-[92dvh] w-[min(1180px,96vw)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
      >
          {quickViewItem ? (
            <ProcedureBookingModal
              item={quickViewItem}
              onClose={() => setIsQuickViewOpen(false)}
              onSaved={() => {
                setIsQuickViewOpen(false);
                void load();
                void loadCalendar();
              }}
              onOpenRecord={
                canOpenProcedureRecord
                  ? () => {
                      setRecordEntry({
                        patientId: quickViewItem.patientId,
                        step: "record",
                        scheduledCaseId: quickViewItem.id,
                        patientName: quickViewItem.patientName,
                        procedureName: quickViewItem.procedureName,
                        doctorId: quickViewItem.doctorId,
                        date: quickViewItem.scheduledDate,
                      });
                    }
                  : undefined
              }
              onOpenFullDetail={() => {
                /*
                 * The booking wizard, opened on this visit, as the OPD
                 * calendar's Full edit does: the screen a visit is booked on is
                 * the one it is changed on, consultation and procedure together.
                 * The wizard edits a visit through its consultation, so a
                 * sitting booked without one keeps the full procedure detail.
                 */
                if (quickViewItem.consultationAppointmentId) {
                  setBookingPrefill({
                    branchId: calendarBranch?.id,
                    editAppointmentId: quickViewItem.consultationAppointmentId,
                    patient: {
                      id: quickViewItem.patientId,
                      fullName: quickViewItem.patientName,
                      patientNumber:
                        quickViewItem.patientNumber ?? quickViewItem.patientId,
                      phone: getProcedurePatientPhone(quickViewItem),
                    },
                  });
                  return;
                }
                setDetailCaseId(quickViewItem.id);
              }}
              onBookAnother={
                canBookVisit
                  ? (item) => {
                    // The wizard opens with this patient already loaded, so the
                    // search step is skipped and only the slot is chosen — the same
                    // action the OPD appointment popup offers.
                    setBookingPrefill({
                      branchId: calendarBranch?.id,
                      patient: {
                        id: item.patientId,
                        fullName: item.patientName,
                        patientNumber: item.patientNumber ?? item.patientId,
                        phone: getProcedurePatientPhone(item),
                      },
                    });
                  }
                  : undefined
              }
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Booking, over the calendar rather than instead of it. The same wizard
          the OPD calendar opens, so the two screens book identically. */}
      <Dialog
        open={Boolean(bookingPrefill)}
        onOpenChange={(open) => {
          if (!open) {
            setBookingPrefill(null);
            returnToCalendar();
          }
        }}
      >
        <DialogContent
        /* Closing is a deliberate act here, as it is in every other
           procedure dialog: a stray click on the calendar behind must not
           discard what is on screen. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        showCloseButton={false}
        className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-hidden p-0`}
      >
          <DialogTitle className="sr-only">Schedule Procedure</DialogTitle>
          <DialogDescription className="sr-only">
            Book a procedure, and a consultation alongside it if needed.
          </DialogDescription>
          {bookingPrefill ? (
            <ReceptionBookingWizard
              fontVariableClass={receptionFontClass}
              onClose={() => {
                setBookingPrefill(null);
                returnToCalendar();
              }}
              prefill={bookingPrefill}
              onBooked={() => {
                setBookingPrefill(null);
                // The visit itself changed, so the quick view it was opened from
                // is done too.
                setIsQuickViewOpen(false);
                returnToCalendar();
                // Both views are refreshed: the booking may land on the day in
                // view or on another, and the list is not date-scoped.
                void load();
                void loadCalendar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Finding a booking that is not on the day in view — the one question
          a date-scoped calendar cannot answer on its own. */}
      <ProcedureSearchDialog
        open={isSearchOpen}
        onOpenChange={setIsSearchOpen}
        branchId={calendarBranch?.id}
        onSelect={(item) => {
          // Land on the booking itself rather than on its date: the reason for
          // searching was this booking. The search stays open underneath, so
          // closing the booking goes back to the results.
          handleQuickView(item);
        }}
      />

      {/* The full detail, over the calendar rather than instead of it. */}
      <Dialog
        open={Boolean(detailCaseId)}
        onOpenChange={(open) => {
          if (!open) {
            setDetailCaseId(null);
            returnToCalendar();
            // The detail can change a status or a consent, so the grid behind
            // it is refreshed on the way out rather than left stale.
            void load();
            void loadCalendar();
            refreshQuickView();
          }
        }}
      >
        <DialogContent
        /* Closing is a deliberate act here, as it is in every other
           procedure dialog: a stray click on the calendar behind must not
           discard what is on screen. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        showCloseButton={false}
        className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-y-auto p-0`}
      >
          <ModalHeaderBand
            title="Procedure Details"
            description="Full detail for the scheduled procedure."
            onClose={() => {
              setDetailCaseId(null);
              returnToCalendar();
              refreshQuickView();
            }}
          />
          {detailCaseId ? (
            <ViewScheduledProcedurePage
              id={detailCaseId}
              layoutMode="modal"
              onClose={() => {
                setDetailCaseId(null);
                returnToCalendar();
                refreshQuickView();
              }}
            />
          ) : null}
          <ModalBottomSpacer />
        </DialogContent>
      </Dialog>

      {/* Writing up the sitting, without leaving the day it belongs to. */}
      <Dialog
        // Enforced here as well as by hiding the ways in.
        open={Boolean(recordEntry) && canOpenProcedureRecord}
        onOpenChange={(open) => {
          if (!open) {
            setRecordEntry(null);
            void load();
            void loadCalendar();
            refreshQuickView();
          }
        }}
      >
        <DialogContent
        /* Closing is a deliberate act here, as it is in every other
           procedure dialog: a stray click on the calendar behind must not
           discard what is on screen. */
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.preventDefault()}
        showCloseButton={false}
        className={`flex ${MODAL_WIDE_SIZE_CLASS} flex-col gap-0 overflow-y-auto p-0`}
      >
          {/* No band here: the record draws its own, with the close in it. */}
          <DialogTitle className="sr-only">Procedure Record</DialogTitle>
          <DialogDescription className="sr-only">
            Document the procedure and collect sign-offs.
          </DialogDescription>
          {recordEntry ? (
            <ProcedureRecordPage
              layoutMode="modal"
              entry={recordEntry}
              onClose={() => {
                setRecordEntry(null);
                refreshQuickView();
              }}
            />
          ) : null}
          <ModalBottomSpacer />
        </DialogContent>
      </Dialog>
    </>
  );
}
