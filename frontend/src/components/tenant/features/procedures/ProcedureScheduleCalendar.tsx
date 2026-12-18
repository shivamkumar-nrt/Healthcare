"use client";

import {
  CalendarClock,
  ExternalLink,
  IndianRupee,
  MessageSquare,
  Settings2,
  Stethoscope,
  Syringe,
  User,
  Users,
} from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { HeaderDatePicker } from "@/components/tenant/dashboard/components/HeaderDatePicker";
import {
  CalendarVisibleLanesDialog,
  type CalendarVisibleLaneOption,
} from "@/components/tenant/features/calendar/visible-lanes/CalendarVisibleLanesDialog";
import {
  buildCalendarVisibleLanesStorageKey,
  isSameLaneIdSet,
  keepAvailableLaneIds,
} from "@/components/tenant/features/calendar/visible-lanes/calendar-visible-lanes.helpers";
import { useCalendarVisibleLaneSelection } from "@/components/tenant/features/calendar/visible-lanes/useCalendarVisibleLaneSelection";
import {
  CalendarAddButton,
  CalendarBranchSwitcher,
  CalendarLaneHeader,
  CalendarLiveToggle,
  CalendarSearchButton,
  CalendarSegmentedToggle,
  CalendarSidebarToggle,
  CalendarStatusPanel,
  CalendarStatusPillsMobile,
  CalendarToolbar,
  CalendarTotalCount,
} from "@/components/tenant/features/calendar/shell/CalendarShell";
import type { CalendarBranchOption } from "@/components/tenant/features/calendar/shell/CalendarShell";
import type { CalendarStatusChip } from "@/components/tenant/features/calendar/shell/calendar-shell.types";
import {
  CalendarClosedDayBanner,
  CalendarEmptySlot,
  CalendarGridCorner,
  CalendarGridEmptyState,
  CalendarGridFrame,
  CalendarLaneColumn,
  CalendarLaneRules,
  CalendarLaneSkeletons,
  CalendarMobileStatusTrailing,
  CalendarNowLine,
  CalendarTimeGutter,
  CalendarWorkspaceSidebar,
} from "@/components/tenant/features/calendar/grid/CalendarGrid";
import {
  CalendarSidebarCard,
  CalendarSidebarEmpty,
  CalendarSidebarList,
  CalendarSidebarSkeletons,
} from "@/components/tenant/features/calendar/sidebar/CalendarSidebar";
import * as GRID_STYLES from "@/components/tenant/features/calendar/grid/calendar-grid.styles";
import {
  CALENDAR_START_MINUTES,
  buildCalendarSlotFrameStarts,
  buildCalendarTimeLabels,
  formatCalendarNowLabel,
  getCalendarTimePosition,
  isCalendarDateToday,
  isCalendarSlotPast,
  isNowWithinCalendarWindow,
  layoutCalendarSlotFrames,
  resolveCalendarMetrics,
  type CalendarFrameDemand,
} from "@/components/tenant/features/calendar/grid/calendar-grid.geometry";
import {
  useCalendarClock,
  useCalendarIsMobile,
  useCalendarScrollSync,
  useCalendarSidebarState,
} from "@/components/tenant/features/calendar/useCalendarViewport";
import { useCalendarClosures } from "@/components/tenant/features/calendar/useCalendarClosures";
import {
  useFullWidthWorkspace,
  useTenantDashboardContext,
} from "@/components/tenant/dashboard/tenant-dashboard-context";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import { useAppearance } from "@/contexts/AppearanceContext";
import { buildScheduleContactActionHref } from "@/components/tenant/features/schedule/ScheduleCalendarContactActions.helpers";
import { getVisitNatureColorVar } from "@/components/tenant/features/schedule/appointment-visit-nature.helpers";
import {
  AppointmentPaymentDialog,
  type AppointmentPaymentTarget,
} from "@/components/tenant/features/schedule/AppointmentPaymentDialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { buildConsultationEmrHref } from "@/components/tenant/features/patients/patient-emr-entry.helpers";
import { useClinicalRecordAccess } from "@/components/tenant/features/calendar/use-clinical-record-access";
import { CalendarTooltip } from "@/components/tenant/features/calendar/shell/CalendarTooltip";
import { useAuth } from "@/contexts/AuthContext";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProcedureScheduledCase } from "@/services/procedure-workflow.service";
import {
  getProcedurePatientPhone,
  minutesToClockTime,
  type ProcedureCalendarSlotContext,
  PROCEDURE_STATUS_ACCENTS,
  PROCEDURE_STATUS_COLORS,
  PROCEDURE_STATUS_DOTS,
  PROCEDURE_STATUS_SEQUENCE,
  getAllowedNextProcedureStatuses,
  resolveProcedureCardStyle,
  buildProcedureCalendarLanes,
  buildProcedureCalendarStaffLanes,
  filterProcedureCasesByStaff,
  PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,
  procedureStaffLabel,
  selectVisibleProcedureStaffLanes,
  type ProcedureCalendarStaff,
  type ProcedureCalendarLane,
  buildProcedureWeekDates,
  buildProcedureWeekLanes,
  PROCEDURE_WEEK_DAY_COUNT,
  formatProcedureCalendarTime,
  getProcedureCalendarStats,
  getLocalProcedureDateString,
  getProcedureDurationMinutes,
  getProcedureText,
  procedureTimeToMinutes,
} from "./procedure-calendar.helpers";
import {
  isProcedureMovable,
  PROCEDURE_DRAG_MIME,
  type ProcedureMoveTarget,
} from "./procedure-drag.helpers";

/**
 * How finely this grid is divided.
 *
 * A flat ten minutes, unlike the appointments calendar, which takes its step
 * from the shortest slot any rostered doctor offers. A procedure has no roster
 * behind it, so there is nothing to derive the step from; ten minutes is fine
 * enough that a booking lands where it was clicked and coarse enough that a
 * twelve-hour day is not seven hundred frames.
 *
 * Everything else about the grid's geometry — how tall a frame is, how much gap
 * a card leaves, where the whole thing starts and ends — is the shared
 * reference geometry, so this calendar and the OPD one measure alike and both
 * follow the clinic's text size.
 */
const SLOT_DURATION_MINUTES = 10;

/**
 * A control sitting on a deep booking card.
 *
 * White at low alpha rather than the status palette, because the card behind it
 * is already the status colour — a coloured pill on it repeats the fact in a
 * shade that fights its own ground.
 */
const CARD_CONTROL =
  "inline-flex min-h-6 items-center rounded border border-white/25 bg-white/15 px-1.5 py-0.5 text-[0.5625rem] text-white cursor-pointer transition-colors hover:bg-white/25 disabled:opacity-50 disabled:cursor-wait";

/**
 * A room column's colour: the one set for that room in Settings › Appearance,
 * or the clinic's brand colour, which is what every column used before rooms
 * could be coloured. A `var()` with the brand as its fallback, so the page only
 * declares `--cal-room-<id>` for the rooms a clinic has coloured. A column with
 * no room (the unassigned one, or a doctor column) keeps the brand colour.
 */
function getRoomLaneColor(roomId: string | null | undefined): string {
  return roomId && /^[0-9a-f-]+$/i.test(roomId)
    ? `var(--cal-room-${roomId.toLowerCase()}, var(--brand-primary))`
    : "var(--brand-primary)";
}


interface ProcedureScheduleCalendarProps {
  items: ProcedureScheduledCase[];
  /** The branch's Aesthetic Consultants and therapists: one column each. */
  staff?: ProcedureCalendarStaff[];
  loading: boolean;
  totalItems: number;
  selectedDate: Date;
  onDateChange: (date: Date) => void;
  onQuickView: (item: ProcedureScheduledCase) => void;
  /**
   * Opens booking. Carries the slot when it was started from one, so the
   * wizard lands on that date, time and provider rather than making reception
   * re-enter what they just clicked — which is how the OPD calendar behaves.
   */
  onScheduleProcedure: (slot?: ProcedureCalendarSlotContext) => void;
  /** The status filter, so the calendar can narrow itself like the list does. */
  statusFilter?: string;
  onStatusFilterChange?: (status: string) => void;
  /** Status changes inside their undo window, so a card can show it is moving. */
  pendingStatus?: Record<string, ProcedureScheduledCase["status"]>;
  /** Changing a booking's status without leaving the grid, as OPD allows. */
  onRequestStatus?: (
    item: ProcedureScheduledCase,
    status: ProcedureScheduledCase["status"],
  ) => void;
  /**
   * Dropping a card on an empty slot, as the OPD calendar allows.
   *
   * Absent leaves every card undraggable and every slot inert — the page owns
   * the move because it owns the fetch that has to be reloaded after one.
   */
  onMoveProcedure?: (
    item: ProcedureScheduledCase,
    target: ProcedureMoveTarget,
  ) => void;
  /** Finding a booking on a date other than the one shown. */
  onSearch?: () => void;
  /**
   * Writing the sitting up, from the day's list.
   *
   * Takes the whole case rather than its id: the record wizard opens straight
   * on the procedure record step for this patient, and the patient, procedure,
   * doctor and date it needs to do that are all on the row the desk clicked.
   * Looking them back up from an id would be a second request for what is
   * already in hand.
   */
  /**
   * Opens the sitting's record. Left out for a role that may not write one
   * (reception books sittings, it does not record them), and then the card
   * offers no way in.
   */
  onOpenRecord?: (item: ProcedureScheduledCase) => void;
  /** After a payment is taken from the day's list, so the page can reload. */
  onPaymentCollected?: () => void;
  /**
   * Day or week, owned by the page because the page owns the fetch.
   *
   * It was local state here, and so the toggle could only change the date
   * picker's step: the grid went on drawing one day of room columns while the
   * button sat highlighted, which is a control reporting work it did not do.
   */
  calendarRange: "day" | "week";
  onCalendarRangeChange: (range: "day" | "week") => void;
  /**
   * Pointing this calendar at another site, without moving the rest of the app.
   *
   * The same control the appointments calendar carries, and owned by the page
   * for the same reason the range is: the page holds every fetch this grid
   * draws from, so it holds the branch those fetches are scoped to.
   */
  branches?: CalendarBranchOption[];
  calendarBranchId?: string | null;
  /** What the header is on, so the menu can name it and the trigger can differ. */
  headerBranchId?: string | null;
  onCalendarBranchChange?: (branchId: string) => void;
}

function getProcedureDisplayPatientId(item: ProcedureScheduledCase) {
  return (
    getProcedureText(item.patientNumber) ||
    getProcedureText(item.patientId).slice(0, 8) ||
    "Patient"
  );
}

export function ProcedureScheduleCalendar({
  items,
  staff = [],
  loading,
  totalItems,
  selectedDate,
  onDateChange,
  onQuickView,
  onScheduleProcedure,
  statusFilter = "all",
  onStatusFilterChange,
  pendingStatus,
  onRequestStatus,
  onMoveProcedure,
  onSearch,
  onOpenRecord,
  onPaymentCollected,
  calendarRange,
  onCalendarRangeChange,
  branches = [],
  calendarBranchId = null,
  headerBranchId = null,
  onCalendarBranchChange,
}: ProcedureScheduleCalendarProps) {
  const { activeBranch, navigateTo } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const {
    isOpen: sidebarOpen,
    setIsOpen: setSidebarOpen,
  } = useCalendarSidebarState();
  // Always docked beside the grid: the title row that held the pin is gone.
  const sidebarPinned = true;
  const { canOpenConsultationRecord } = useClinicalRecordAccess();
  const { user, permissionSlugs, permissionsLoading, can } = useAuth();
  // The same permission the appointments calendar asks before taking money.
  const canCollectPayments =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:finance.billing:payment");
  // Booking opens the reception wizard; POST /booking/visits takes either.
  const canSchedule =
    can("opd.appointment", "booking") || can("procedure.workflow", "create");
  // The sitting whose payment is being collected; null keeps the popup closed.
  const [paymentTarget, setPaymentTarget] =
    useState<AppointmentPaymentTarget | null>(null);

  /**
   * The EMR of the consultation booked with this sitting, when there is one.
   *
   * Only a sitting that came with a consultation offers it - a procedure-only
   * booking has no write-up behind it to open - and only to a role that may
   * open clinical records.
   */
  const getEmrHref = (item: ProcedureScheduledCase): string | null =>
    canOpenConsultationRecord && item.consultationAppointmentId
      ? buildConsultationEmrHref(item.consultationAppointmentId)
      : null;

  const [isAutoRefresh, setIsAutoRefresh] = useState(true);
  /*
   * The id is held here as well as on the drag event because `dataTransfer` is
   * unreadable during `dragover` — every empty cell has to decide whether to
   * light up, and it can only ask React. The OPD grid holds it the same way.
   */
  const [draggingCaseId, setDraggingCaseId] = useState<string | null>(null);

  /*
   * Screen size, the clock and the three scroll boxes are the shared calendar
   * viewport, not this screen's business.
   *
   * The gutter width, the sidebar width and whether an unpinned sidebar dims
   * the page behind it are set in inline styles or computed layout, so a `md:`
   * class cannot express them; the hook reads the same 768px threshold the
   * appointments calendar reads.
   */
  const isMobile = useCalendarIsMobile();
  const now = useCalendarClock();

  /*
   * Fold the shell's navigation rail away while this grid is open.
   *
   * Released on unmount, which is what the list view of this page relies on:
   * it renders instead of the calendar, so switching to it hands the rail back
   * without the page having to say so.
   */
  useFullWidthWorkspace();
  const {
    bodyRef: calendarScrollRef,
    headerRef: roomHeaderScrollRef,
    gutterRef: timeGutterScrollRef,
    scrollTop: calendarScrollTop,
    onBodyScroll,
  } = useCalendarScrollSync();

  /**
   * The grid's pixel geometry, resolved from the text size actually in force.
   *
   * This grid is drawn in absolute pixels, so a clinic that asked for larger
   * type used to get the same 38px rows with bigger text inside them and a
   * clipped card at the bottom of each. The shared metrics keep the arithmetic
   * and let the rows grow with the type, exactly as the OPD grid does.
   */
  const { rootFontSize } = useAppearance();
  const { minSlotHeight, topPadding, slotGap } = useMemo(
    () => resolveCalendarMetrics(rootFontSize),
    [rootFontSize],
  );

  // Columns are people (02-11-2026): every Aesthetic Consultant and therapist
  // of the branch, from the staff list rather than from the bookings, so a day
  // with nothing booked still shows everyone. Rooms are no longer booked.
  const isWeekView = calendarRange === "week";

  /** The seven dates the week covers, starting from the day on screen. */
  const weekDates = useMemo(
    () => (isWeekView ? buildProcedureWeekDates(selectedDate) : []),
    [isWeekView, selectedDate],
  );

  /*
   * ─── Select visible staff ──────────────────────────
   *
   * The OPD calendar's "Select visible doctors", for this calendar's people:
   * the same dialog, remembered per user and per branch under a key of its
   * own. Everyone who could have a column is on offer — the roster and anyone
   * else with a sitting in view — and with no pick everyone is shown, as
   * before. The day view shows only the chosen columns; a week column is a
   * day, so there the pick narrows whose sittings are drawn.
   */
  const [isVisibleStaffDialogOpen, setIsVisibleStaffDialogOpen] =
    useState(false);
  const staffLanes = useMemo(
    () => buildProcedureCalendarStaffLanes(items, staff),
    [items, staff],
  );
  const staffLaneIds = useMemo(
    () =>
      staffLanes.flatMap((lane) => (lane.doctorId ? [lane.doctorId] : [])),
    [staffLanes],
  );
  const visibleStaffStorageKey = useMemo(
    () =>
      buildCalendarVisibleLanesStorageKey(
        PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,
        calendarBranchId ?? activeBranch?.id ?? null,
        user?.id ?? null,
      ),
    [activeBranch?.id, calendarBranchId, user?.id],
  );
  const { pickedIds: pickedStaffIds, savePickedIds: savePickedStaffIds } =
    useCalendarVisibleLaneSelection(visibleStaffStorageKey);
  /** The pick, less anyone no longer in view. Empty means nobody has chosen. */
  const explicitVisibleStaffIds = useMemo(
    () => keepAvailableLaneIds(staffLaneIds, pickedStaffIds),
    [pickedStaffIds, staffLaneIds],
  );
  const visibleStaffLanes = useMemo(
    () => selectVisibleProcedureStaffLanes(staffLanes, explicitVisibleStaffIds),
    [explicitVisibleStaffIds, staffLanes],
  );
  const visibleStaffIds = useMemo(
    () =>
      visibleStaffLanes.flatMap((lane) =>
        lane.doctorId ? [lane.doctorId] : [],
      ),
    [visibleStaffLanes],
  );
  const visibleWeekItems = useMemo(
    () => filterProcedureCasesByStaff(items, explicitVisibleStaffIds),
    [explicitVisibleStaffIds, items],
  );
  const staffVisibilityOptions = useMemo<CalendarVisibleLaneOption[]>(
    () =>
      staffLanes.flatMap((lane) =>
        lane.doctorId
          ? [
              {
                id: lane.doctorId,
                name: lane.title,
                detail: lane.subtitle,
                searchText: `${lane.title} ${lane.subtitle}`,
                color: getRoomLaneColor(lane.roomId),
                count: lane.count,
              },
            ]
          : [],
      ),
    [staffLanes],
  );
  const handleApplyVisibleStaff = useCallback(
    (ids: string[]) => {
      // Everyone ticked is the default, stored as no pick at all: someone who
      // joins the branch later then gets a column instead of being hidden by
      // a list made before they existed.
      savePickedStaffIds(isSameLaneIdSet(ids, staffLaneIds) ? [] : ids);
    },
    [savePickedStaffIds, staffLaneIds],
  );

  const calendarLanes = useMemo(
    () =>
      isWeekView
        ? buildProcedureWeekLanes(visibleWeekItems, weekDates)
        : visibleStaffLanes,
    [isWeekView, visibleStaffLanes, visibleWeekItems, weekDates],
  );
  const stats = useMemo(() => getProcedureCalendarStats(items), [items]);

  /**
   * The toolbar counters.
   *
   * These used to be inert labels beside a status dropdown that did the actual
   * filtering — two controls for one job. They are the filter now, as on the
   * appointments calendar, and the dropdown is gone.
   */
  const statusChips = useMemo<CalendarStatusChip[]>(() => {
    // Colours are attached below, once, rather than repeated on every entry.
    type ChipSeed = Pick<CalendarStatusChip, "key" | "label" | "count">;
    // Cancelled and Not Available are boxes like the rest, always shown — the
    // same six filters on every day, as the OPD calendar has.
    const chips: ChipSeed[] = [
      { key: "Scheduled", label: "Scheduled", count: stats.scheduled },
      { key: "Pre-Op", label: "Pre-Op", count: stats.preOp },
      { key: "Engaged", label: "Engaged", count: stats.engaged },
      { key: "Checked Out", label: "Checked Out", count: stats.checkedOut },
      { key: "Cancelled", label: "Cancelled", count: stats.cancelled },
      { key: "Not Available", label: "Not Available", count: stats.notAvailable },
    ];
    return chips.map((chip) => ({
      ...chip,
      // The same accent the sidebar card washes itself in, so a status is one
      // colour wherever it appears on this screen.
      color:
        PROCEDURE_STATUS_ACCENTS[
          chip.key as ProcedureScheduledCase["status"]
        ] ?? undefined,
      badgeClassName:
        PROCEDURE_STATUS_COLORS[
          chip.key as ProcedureScheduledCase["status"]
        ] ?? "",
      dotClassName:
        PROCEDURE_STATUS_DOTS[chip.key as ProcedureScheduledCase["status"]] ??
        "",
    }));
  }, [stats]);

  const activeStatusKey =
    statusFilter && statusFilter !== "all" ? statusFilter : null;

  const toggleStatusFilter = useCallback(
    (key: string) => {
      // Clicking the pill already in force clears it, which is the only way
      // back to "all" now that the dropdown has gone.
      onStatusFilterChange?.(activeStatusKey === key ? "all" : key);
    },
    [activeStatusKey, onStatusFilterChange],
  );
  const sortedItems = useMemo(
    () =>
      [...items].sort(
        (left, right) =>
          procedureTimeToMinutes(left.scheduledTime) -
          procedureTimeToMinutes(right.scheduledTime),
      ),
    [items],
  );
  const timeLabels = useMemo(() => buildCalendarTimeLabels(), []);
  const slotFrameStarts = useMemo(
    () => buildCalendarSlotFrameStarts(SLOT_DURATION_MINUTES),
    [],
  );
  const casesByLaneAndStart = useMemo(() => {
    const map = new Map<string, Map<number, ProcedureScheduledCase[]>>();

    calendarLanes.forEach((lane) => {
      const startMap = new Map<number, ProcedureScheduledCase[]>();
      lane.cases.forEach((item) => {
        const start = procedureTimeToMinutes(item.scheduledTime);
        const key =
          Math.floor(start / SLOT_DURATION_MINUTES) * SLOT_DURATION_MINUTES;
        startMap.set(key, [...(startMap.get(key) ?? []), item]);
      });
      map.set(lane.id, startMap);
    });

    return map;
  }, [calendarLanes]);
  /**
   * A frame holding several cases grows to hold them all.
   *
   * Each stacked case wants a full row of its own, so a slot with three cases
   * asks for three rows and every frame is finally as tall as the busiest lane
   * over it — which is what keeps the lanes aligned to one another.
   */
  const frameDemands = useMemo(() => {
    const demands: CalendarFrameDemand[] = [];
    casesByLaneAndStart.forEach((caseMap) => {
      caseMap.forEach((cases, start) => {
        demands.push({
          startMinutes: start,
          endMinutes: start + SLOT_DURATION_MINUTES,
          height: minSlotHeight * Math.max(cases.length, 1),
        });
      });
    });
    return demands;
  }, [casesByLaneAndStart, minSlotHeight]);

  const { slotFrameHeights, slotFrameTops, dynamicTotalHeight } = useMemo(
    () =>
      layoutCalendarSlotFrames({
        frameStarts: slotFrameStarts,
        frameDurationMinutes: SLOT_DURATION_MINUTES,
        minSlotHeight,
        topPadding,
        demands: frameDemands,
      }),
    [frameDemands, minSlotHeight, slotFrameStarts, topPadding],
  );

  /**
   * Where a minute sits on this grid.
   *
   * The window is clamped because a case can be booked at an hour the grid does
   * not draw, and pinning it to the nearest edge is more useful than positioning
   * it off screen. Frames are counted from the grid's own first frame rather
   * than from midnight, which is the same thing while the step divides the hour.
   */
  const getTop = useCallback(
    (totalMinutes: number) =>
      getCalendarTimePosition(totalMinutes, slotFrameTops, slotFrameHeights, {
        frameDurationMinutes: SLOT_DURATION_MINUTES,
        fallbackSlotHeight: minSlotHeight,
        originMinutes: CALENDAR_START_MINUTES,
        clampToWindow: true,
        totalHeight: dynamicTotalHeight,
      }),
    [dynamicTotalHeight, minSlotHeight, slotFrameHeights, slotFrameTops],
  );

  const isToday = useMemo(
    () => isCalendarDateToday(selectedDate),
    [selectedDate],
  );

  // ─── Closures ──────────────────────────────────────
  /*
   * Two reasons a column can be shut, and the shared hook reads both.
   *
   * A doctor's leave says nothing about a grid whose columns are rooms — true
   * of the room view, and wrong the moment the grid is grouped by doctor, which
   * it can be. A surgeon on approved leave was shown as an ordinary bookable
   * column, and the booking API refuses that date anyway, so the slot promised
   * something the server would decline.
   *
   * The hook asks `describeLaneClosure`, the same predicate the OPD calendar
   * asks, so the two grids withhold exactly the same slots for exactly the same
   * reasons — and now from one implementation rather than two copies of it.
   */
  const dateKey = useMemo(
    () => getLocalProcedureDateString(selectedDate),
    [selectedDate],
  );
  const { laneClosures, clinicHoliday: closure } = useCalendarClosures({
    branchId: activeBranch?.id ?? null,
    dateKey,
    lanes: calendarLanes,
  });

  /**
   * Where a card dropped on this lane at this minute would land.
   *
   * Null means the lane takes no drop. Two lanes cannot answer what a drop
   * means: the week view's day columns hold every room at once, and a lane
   * built from a `roomLabel` the tenant never registered has no room to book
   * against. Guessing on either would silently file a sitting in the wrong
   * place, so both refuse — the same way OPD's all-doctor columns do.
   *
   * The unassigned lane is NOT one of those: it means "no room booked", which
   * is a real place to put a sitting, and dropping there clears the room.
   */
  const laneDropTarget = useCallback(
    (
      lane: ProcedureCalendarLane,
      minute: number,
    ): ProcedureMoveTarget | null => {
      if (!onMoveProcedure || lane.showsAllRooms || !lane.doctorId) {
        return null;
      }
      // A person's column: the time moves, the room is left as it is, and
      // the page refuses a column that is not one of the sitting's people.
      return {
        staffId: lane.doctorId,
        dateKey: lane.dateKey ?? dateKey,
        startTime: minutesToClockTime(minute),
      };
    },
    [dateKey, onMoveProcedure],
  );

  /*
   * A finished or cancelled sitting is history, and the server refuses to move
   * one — so the card must not offer the drag either. Named rather than
   * inlined because the card asks it three times: to be draggable, to pick its
   * cursor, and to guard the drag it starts.
   */
  const canDragCase = useCallback(
    (item: ProcedureScheduledCase) =>
      Boolean(onMoveProcedure) && isProcedureMovable(item),
    [onMoveProcedure],
  );

  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNowLine = isToday && isNowWithinCalendarWindow(nowMinutes);
  const nowLineTop = showNowLine ? getTop(nowMinutes) : 0;
  const nowTimeLabel = formatCalendarNowLabel(now);

  const renderProcedureCard = (
    item: ProcedureScheduledCase,
    cardHeight: number,
    /** Name the person on the card: the column is a day, not a person. */
    showsRoom = false,
  ) => (
    <div
      key={item.id}
      role="button"
      tabIndex={0}
      draggable={canDragCase(item)}
      onDragStart={(event) => {
        if (!canDragCase(item)) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(PROCEDURE_DRAG_MIME, item.id);
        // Some browsers start no drag at all without a text/plain payload.
        event.dataTransfer.setData("text/plain", item.id);
        setDraggingCaseId(item.id);
      }}
      onDragEnd={() => setDraggingCaseId(null)}
      className={`rounded-md overflow-hidden text-left transition-all border border-black/10 hover:shadow-md shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] ${
        canDragCase(item) ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${draggingCaseId === item.id ? "opacity-50" : ""}`}
      style={{
        height: cardHeight,
        /*
         * Built like the OPD card: the Procedure visit type fills the body and
         * the status is the wide left strip, both from Settings › Appearance.
         * The room is named by the column header (or on the card in the week
         * view), so the strip no longer has to carry it.
         */
        ...resolveProcedureCardStyle(pendingStatus?.[item.id] ?? item.status),
      }}
      onClick={() => onQuickView(item)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onQuickView(item);
        }
      }}
    >
      <div className="h-full pl-1.5 pr-2 py-1 overflow-hidden">
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <p
              className="text-[0.625rem] md:text-[0.6875rem] text-white truncate"
              style={{ fontWeight: 600 }}
            >
              {item.patientName}
            </p>
            {cardHeight >= 30 ? (
              <p className="text-[0.5625rem] text-white/80 truncate">
                {item.procedureName}
              </p>
            ) : null}
            {/* Who, on a column that holds everyone's day. Left off the day
                view, where the column header already says it. */}
            {showsRoom ? (
              <p
                className="text-[0.5625rem] text-white/80 truncate"
                title={procedureStaffLabel(item)}
              >
                {procedureStaffLabel(item)}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {(() => {
              const emrHref = getEmrHref(item);
              return emrHref ? (
                <CalendarTooltip label="EMR">
                  <button
                    type="button"
                    aria-label={`Open medical record for ${item.patientName}`}
                    // The card behind this opens the quick view; without this
                    // the click would do both.
                    onClick={(event) => {
                      event.stopPropagation();
                      navigateTo(emrHref);
                    }}
                    onKeyDown={(event) => event.stopPropagation()}
                    className="flex items-center rounded p-0.5 text-white transition-colors hover:bg-white/20"
                  >
                    <Stethoscope className="h-3 w-3" aria-hidden="true" />
                  </button>
                </CalendarTooltip>
              ) : null;
            })()}
            <span className="text-[0.625rem] text-white/80">
              {formatProcedureCalendarTime(
                procedureTimeToMinutes(item.scheduledTime),
              )}
            </span>
          </div>
        </div>
        {/* 34, not 28: the status control inside this row is 24px tall now,
            so a card that only cleared the old threshold would clip it. */}
        {cardHeight >= 34 ? (
          <div className="mt-1 flex items-center gap-1 overflow-hidden">
            {onRequestStatus ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    // The card behind this opens the quick view; without this
                    // the click would do both.
                    onClick={(event) => event.stopPropagation()}
                    disabled={!!pendingStatus?.[item.id]}
                    // No status colour on the control: the card behind it is
                    // already that colour, so a coloured pill said it twice.
                    className={CARD_CONTROL}
                    title="Change status"
                  >
                    {pendingStatus?.[item.id] ?? item.status}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="w-40"
                  onClick={(event) => event.stopPropagation()}
                >
                  <DropdownMenuLabel className="text-[0.625rem]">
                    Change status
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {PROCEDURE_STATUS_SEQUENCE.map((status) => (
                    <DropdownMenuItem
                      key={status}
                      disabled={
                        !getAllowedNextProcedureStatuses(item.status).includes(
                          status,
                        )
                      }
                      onClick={() => onRequestStatus(item, status)}
                      className="text-xs"
                    >
                      <span
                        className={`mr-2 h-2 w-2 rounded-full ${PROCEDURE_STATUS_DOTS[status]}`}
                      />
                      {status}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <span className={CARD_CONTROL}>{item.status}</span>
            )}
            <span className="text-[0.5625rem] text-white/60">-</span>
            <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 truncate">
              {item.anesthesiaType}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );

  const renderEmptySlot = (
    laneId: string,
    minute: number,
    laneDoctorId: string | null,
    /** Where a card dropped here lands; null on a lane that takes no drop. */
    dropTarget: ProcedureMoveTarget | null = null,
    /** The column's own date; a week column is not the selected day. */
    slotDateKey: string = dateKey,
  ) => {
    const top = getTop(minute);
    const height = Math.max(getTop(minute + SLOT_DURATION_MINUTES) - top - slotGap, 1);

    /*
     * Closed for this *column*, not merely for the branch.
     *
     * A doctor on approved leave has their own column shut while the clinic
     * around them is open, and the server refuses that booking too — so the grid
     * has to know the difference. What a closed cell looks like, and why it
     * carries no reason of its own, is the shared cell's business.
     */
    const laneClosure = laneClosures.get(laneId) ?? null;

    return (
      <CalendarEmptySlot
        key={`${laneId}-empty-${minute}`}
        timeLabel={formatProcedureCalendarTime(minute)}
        durationMinutes={SLOT_DURATION_MINUTES}
        top={top + slotGap / 2}
        height={height}
        closure={laneClosure}
        isPast={isCalendarSlotPast(slotDateKey, minute, now)}
        canAcceptDrop={Boolean(draggingCaseId && dropTarget)}
        onDropBooking={
          dropTarget
            ? () => {
                const caseId = draggingCaseId;
                setDraggingCaseId(null);
                const item = caseId
                  ? items.find((candidate) => candidate.id === caseId)
                  : undefined;
                if (item) {
                  onMoveProcedure?.(item, dropTarget);
                }
              }
            : undefined
        }
        onClick={() => {
          if (!canSchedule) {
            return;
          }
          onScheduleProcedure({
            date: dateKey,
            time: minutesToClockTime(minute),
            doctorId: laneDoctorId,
          });
        }}
      />
    );
  };

  const renderCalendarLaneColumn = (
    lane: ReturnType<typeof buildProcedureCalendarLanes>[number],
  ) => {
    const laneStartMap =
      casesByLaneAndStart.get(lane.id) ??
      new Map<number, ProcedureScheduledCase[]>();

    return (
      <CalendarLaneColumn key={lane.id} totalHeight={dynamicTotalHeight}>
        <CalendarLaneRules
          laneId={lane.id}
          labels={timeLabels}
          getTop={getTop}
        />

        {slotFrameStarts.map((minute) => {
          const cases: ProcedureScheduledCase[] =
            laneStartMap.get(minute) ?? [];
          if (cases.length === 0) {
            return renderEmptySlot(
              lane.id,
              minute,
              lane.doctorId,
              laneDropTarget(lane, minute),
              lane.dateKey ?? dateKey,
            );
          }

          // A case runs past its own frame when it is longer than one, so the
          // card is drawn to whichever comes later: the end of the longest case
          // in the slot, or the end of the frame itself.
          const top = getTop(minute) + slotGap / 2;
          const rawBottom = Math.max(
            ...cases.map((item) =>
              getTop(
                procedureTimeToMinutes(item.scheduledTime) +
                  getProcedureDurationMinutes(item),
              ),
            ),
            getTop(minute + SLOT_DURATION_MINUTES),
          );
          const height = Math.max(rawBottom - top - slotGap / 2, 1);
          const gap = cases.length > 1 ? slotGap : 0;
          const cardHeight =
            cases.length > 1
              ? Math.max((height - gap * (cases.length - 1)) / cases.length, 1)
              : height;

          return (
            <div
              key={`${lane.id}-booked-${minute}`}
              className="absolute left-1 right-1 md:left-2 md:right-2 flex flex-col z-10"
              style={{ top, height, gap }}
            >
              {cases.map((item) =>
                renderProcedureCard(
                  item,
                  cardHeight,
                  Boolean(lane.showsAllRooms),
                ),
              )}
            </div>
          );
        })}
      </CalendarLaneColumn>
    );
  };

  // The day's list: beside the calendar column on desktop, over the grid on a phone.
  const sidebarPanel = sidebarOpen ? (
    <CalendarWorkspaceSidebar isMobile={isMobile} isPinned={sidebarPinned}>
      {/* The day's counters, and the filter for each, open the list. */}
      <CalendarStatusPanel
        chips={statusChips}
        activeKey={activeStatusKey}
        onToggle={toggleStatusFilter}
        onClear={
          onStatusFilterChange ? () => onStatusFilterChange("all") : undefined
        }
      />

      <CalendarSidebarList>
        {loading ? (
          <CalendarSidebarSkeletons />
        ) : sortedItems.length === 0 ? (
          <CalendarSidebarEmpty icon={CalendarClock} label="No procedures" />
        ) : (
          sortedItems.map((item) => {
            const laneIndex = Math.max(
              calendarLanes.findIndex((lane) =>
                lane.cases.some((caseItem) => caseItem.id === item.id),
              ),
              0,
            );
            const laneColor = getRoomLaneColor(
              calendarLanes[laneIndex]?.roomId,
            );
            // What the row should say it is right now: a status change
            // inside its undo window has not reached the server yet, but
            // it is what reception just asked for.
            const rowStatus = pendingStatus?.[item.id] ?? item.status;
            const phone = getProcedurePatientPhone(item);
            const messageHref = buildScheduleContactActionHref(
              "message",
              phone,
            );
            const emrHref = getEmrHref(item);
            // A dropped sitting has nothing to collect for, and one booked
            // outside any appointment has no bill to collect against.
            // A package bought with part of the price down still owes the
            // rest — offered beside the visit's bill, or on its own when the
            // sitting has no visit bill.
            const packageBill =
              item.packageBilling?.invoiceId &&
              item.packageBilling.amountDue > 0
                ? {
                    invoiceId: item.packageBilling.invoiceId,
                    label: `${item.packageBilling.packageName} balance`,
                    amountDue: item.packageBilling.amountDue,
                  }
                : null;
            // Booked without a consultation: the sitting's own bill.
            const ownBill =
              !item.billingAppointmentId && item.ownBill ? item.ownBill : null;
            const canCollectPayment =
              Boolean(item.billingAppointmentId || ownBill || packageBill) &&
              rowStatus !== "Cancelled" &&
              rowStatus !== "Not Available";

            return (
              <CalendarSidebarCard
                key={item.id}
                accent={PROCEDURE_STATUS_ACCENTS[rowStatus]}
                visitColor={getVisitNatureColorVar("Procedure")}
                ariaLabel={`${item.patientName}, ${formatProcedureCalendarTime(
                  procedureTimeToMinutes(item.scheduledTime),
                )}, ${rowStatus}`}
                title={item.patientName}
                onOpen={() => onQuickView(item)}
                badges={[
                  {
                    key: "staff",
                    label: procedureStaffLabel(item),
                  },
                  {
                    key: "duration",
                    label: `${getProcedureDurationMinutes(item)} min`,
                  },
                ]}
                status={{
                  value: rowStatus,
                  options: [
                    { value: rowStatus, label: rowStatus },
                    ...getAllowedNextProcedureStatuses(rowStatus).map(
                      (status) => ({ value: status, label: status }),
                    ),
                  ],
                  onChange: (value) =>
                    onRequestStatus?.(
                      item,
                      value as ProcedureScheduledCase["status"],
                    ),
                  disabled:
                    !onRequestStatus || Boolean(pendingStatus?.[item.id]),
                  ariaLabel: `Status for ${item.patientName}`,
                }}
                identity={`${getProcedureDisplayPatientId(item)}${
                  phone ? ` · ${phone}` : ""
                }`}
                // What the sitting is for. The same line the OPD card
                // gives the reason for the visit.
                note={item.procedureName}
                meta={{
                  icon: Syringe,
                  color: laneColor,
                  label: item.doctorName.replace("Dr. ", ""),
                  trailing: formatProcedureCalendarTime(
                    procedureTimeToMinutes(item.scheduledTime),
                  ),
                }}
                actions={[
                  // Labelled, like Open: the consultation's write-up is the
                  // record people reach for, and an icon alone does not say so.
                  ...(emrHref
                    ? [
                        {
                          key: "emr",
                          icon: Stethoscope,
                          label: "EMR",
                          title: "Open the consultation's medical record",
                          ariaLabel: `Open medical record for ${item.patientName}`,
                          onClick: () => navigateTo(emrHref),
                        },
                      ]
                    : []),
                  ...(onOpenRecord
                    ? [
                        {
                          key: "open",
                          icon: ExternalLink,
                          label: "Open",
                          title: "Open the procedure record",
                          ariaLabel: `Open the procedure record for ${item.patientName}`,
                          onClick: () => onOpenRecord(item),
                        },
                      ]
                    : []),
                  {
                    key: "patient",
                    icon: User,
                    title: "Patient details",
                    ariaLabel: `Open patient record for ${item.patientName}`,
                    disabled: !item.patientId,
                    onClick: () =>
                      openPatientDetail(item.patientId, item.patientName),
                  },
                  {
                    key: "message",
                    icon: MessageSquare,
                    title: messageHref
                      ? `Message ${phone}`
                      : "No phone number on file",
                    ariaLabel: `Message ${item.patientName}`,
                    disabled: !messageHref,
                    href: messageHref ?? undefined,
                  },
                  // Payment: icon only, named by its tooltip, as on the
                  // appointments list. Only for roles that may take money.
                  ...(canCollectPayments
                    ? [
                        {
                          key: "payment",
                          icon: IndianRupee,
                          title: canCollectPayment
                            ? packageBill
                              ? `Collect payment · ${packageBill.label} due`
                              : "Collect payment"
                            : item.billingAppointmentId
                              ? "Nothing to collect on a dropped sitting"
                              : "No bill linked to this sitting",
                          ariaLabel: `Collect payment for ${item.patientName}`,
                          disabled: !canCollectPayment,
                          onClick: () => {
                            if (item.billingAppointmentId) {
                              setPaymentTarget({
                                id: item.billingAppointmentId,
                                patientName: item.patientName,
                                related: packageBill ? [packageBill] : [],
                              });
                            } else if (ownBill) {
                              setPaymentTarget({
                                id: ownBill.invoiceId,
                                kind: "invoice",
                                label: `Procedure bill ${ownBill.invoiceNumber}`,
                                patientName: item.patientName,
                                related: packageBill ? [packageBill] : [],
                              });
                            } else if (packageBill) {

                              setPaymentTarget({
                                id: packageBill.invoiceId,
                                kind: "invoice",
                                label: packageBill.label,
                                patientName: item.patientName,
                              });
                            }
                          },

                        },
                      ]
                    : []),
                ]}
              />
            );
          })
        )}
      </CalendarSidebarList>
    </CalendarWorkspaceSidebar>
  ) : null;

  return (
    // The day's list is a full-height column beside the calendar rather
    // than under its toolbar, so its counters sit at the very top. On a
    // phone it covers the grid only, keeping the toolbar toggle reachable.
    <div className="h-full flex overflow-hidden bg-white dark:bg-black">
      {/* Built from hex values the server validated; ids are uuids. */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <CalendarToolbar
        heading={`Procedure calendar — ${isWeekView ? "week" : "day"} view`}
        left={
          <>
            {/* Day/Week and the total lead, exactly as on the appointments
                calendar, so the two screens read the same from the left edge.
                The procedure-only controls follow behind a divider. */}
            <CalendarSegmentedToggle
              ariaLabel="Calendar range"
              options={[
                { value: "day", label: "Day" },
                { value: "week", label: "Week" },
              ]}
              value={calendarRange}
              onChange={onCalendarRangeChange}
            />
            <CalendarTotalCount total={totalItems} />
            {/* Search leads with the day and the count here too, so the two
                calendars still read the same from the left edge. */}
            {onSearch ? (
              <CalendarSearchButton
                onClick={onSearch}
                title="Search procedures across any date"
              />
            ) : null}
          </>
        }
        center={
          /* Which day, over the middle of the day — same arrangement as the
             appointments calendar. */
          <>
            <CalendarLiveToggle
              isLive={isAutoRefresh}
              onToggle={() => setIsAutoRefresh((value) => !value)}
            />
            <HeaderDatePicker
              date={selectedDate}
              onChange={onDateChange}
              navigationStepDays={calendarRange === "day" ? 1 : PROCEDURE_WEEK_DAY_COUNT}
              size="prominent"
              // Follow-ups are booked at fixed intervals, so the common
              // jumps are offered rather than stepped to a day at a time.
              quickJumpWeeks={[2, 4, 6, 8, 10, 12]}
            />
          </>
        }
        right={
          <>
            {canSchedule ? (
              <CalendarAddButton
                title="Schedule Procedure"
                onClick={() =>
                  onScheduleProcedure({
                    date: getLocalProcedureDateString(selectedDate),
                    time: "",
                    doctorId: null,
                  })
                }
              />
            ) : null}
            {/* Scopes this calendar alone; the header still scopes the app. */}
            {onCalendarBranchChange ? (
              <CalendarBranchSwitcher
                branches={branches}
                selectedId={calendarBranchId}
                headerBranchId={headerBranchId}
                onSelect={onCalendarBranchChange}
              />
            ) : null}
            <CalendarSidebarToggle
              isOpen={sidebarOpen}
              onToggle={() => setSidebarOpen((value) => !value)}
            />
          </>
        }
        mobileRow={
          <CalendarStatusPillsMobile
            chips={statusChips}
            activeKey={activeStatusKey}
            onToggle={toggleStatusFilter}
            trailing={
              <CalendarMobileStatusTrailing total={totalItems} now={now} />
            }
          />
        }
      />

      {/* One fact the whole grid shares, stated once and named, so the desk can
          tell a patient why rather than just seeing a dead day. */}
      {closure ? (
        <CalendarClosedDayBanner
          reason={closure.name}
          detail="No procedures can be scheduled on this date. Existing cases are still shown and can be rescheduled or cancelled."
        />
      ) : null}

      <div className="flex-1 flex overflow-hidden relative">
        <CalendarGridFrame
          isMobile={isMobile}
          laneMinWidth={
            isWeekView
              ? GRID_STYLES.LANE_MIN_WIDTH_DAY
              : GRID_STYLES.LANE_MIN_WIDTH_DOCTOR
          }
          headerRef={roomHeaderScrollRef}
          gutterRef={timeGutterScrollRef}
          bodyRef={calendarScrollRef}
          onBodyScroll={onBodyScroll}
          corner={
            /* [0,0] Visible staff settings, as OPD's visible doctors */
            <CalendarGridCorner
              icon={<Settings2 className="w-3.5 h-3.5" />}
              srLabel="Select visible staff"
              onClick={() => setIsVisibleStaffDialogOpen(true)}
              disabled={staffLanes.length === 0}
              title="Select visible staff"
              badgeCount={
                staffLanes.length > 0 ? visibleStaffLanes.length : null
              }
            />
          }
          header={
            loading
              ? Array.from({ length: 5 }).map((_, index) => (
                  <div
                    key={`procedure-room-header-loading-${index}`}
                    className="min-w-[160px] md:min-w-[240px] flex-1 border-r border-gray-200 dark:border-zinc-800 px-2 md:px-3 py-2"
                  >
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))
              : calendarLanes.map((lane) => {
                  const laneClosure = laneClosures.get(lane.id) ?? null;
                  return (
                    <CalendarLaneHeader
                      key={lane.id}
                      lane={{
                        ...lane,
                        color: getRoomLaneColor(lane.roomId),
                      }}
                      closure={laneClosure}
                      // The banner above the grid already names a clinic-wide
                      // closure, so the column does not repeat it; a closure
                      // that only covers this column always prints here.
                      isReasonShownInBanner={Boolean(
                        closure &&
                          laneClosure &&
                          closure.name === laneClosure.reason,
                      )}
                    />
                  );
                })
          }
          gutter={
            <CalendarTimeGutter
              labels={timeLabels}
              totalHeight={dynamicTotalHeight}
              getTop={getTop}
            />
          }
          body={
            <div className="flex relative" style={{ height: dynamicTotalHeight }}>
              {loading ? (
                <CalendarLaneSkeletons
                  laneCount={staff.length || 5}
                  keyPrefix="procedure-calendar-shimmer"
                />
              ) : calendarLanes.length === 0 ? (
                <CalendarGridEmptyState message="No therapists or Aesthetic Consultants at this branch" />
              ) : (
                calendarLanes.map((lane) => renderCalendarLaneColumn(lane))
              )}
            </div>
          }
          overlay={
            showNowLine ? (
              <CalendarNowLine
                top={nowLineTop}
                scrollTop={calendarScrollTop}
                label={nowTimeLabel}
              />
            ) : null
          }
        />

        {isMobile ? sidebarPanel : null}
      </div>
      </div>
      {isMobile ? null : sidebarPanel}

      <AppointmentPaymentDialog
        appointment={paymentTarget}
        onOpenChange={(open) => {
          if (!open) {
            setPaymentTarget(null);
          }
        }}
        onCollected={() => onPaymentCollected?.()}
      />

      <CalendarVisibleLanesDialog
        open={isVisibleStaffDialogOpen}
        onOpenChange={setIsVisibleStaffDialogOpen}
        title="Select visible staff"
        description="Choose which staff columns you want to keep visible in the procedure calendar."
        searchPlaceholder="Search staff..."
        noun="staff"
        minSelectionMessage="Select at least one staff member to show in the calendar."
        emptyIcon={Users}
        emptyTitle="No staff found"
        emptyHint="Try a different name or role."
        options={staffVisibilityOptions}
        visibleIds={visibleStaffIds}
        defaultIds={staffLaneIds}
        currentlyVisibleCount={isWeekView ? null : visibleStaffLanes.length}
        onApply={handleApplyVisibleStaff}
      />
    </div>
  );
}
