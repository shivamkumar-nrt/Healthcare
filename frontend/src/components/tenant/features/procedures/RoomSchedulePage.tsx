"use client";

// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Clock,
  DoorOpen,
  List,
  LayoutGrid,
  User,
  Stethoscope,
} from "lucide-react";
import {
  procedureRoomsService,
  type ProcedureRoomStatus,
  type ProcedureRoomType,
} from "@/services/procedure-rooms.service";
import { useRoomsSection } from "./use-rooms-section";
import {
  ROOM_SCHEDULE_ROOM_TYPES,
  buildRoomScheduleRooms,
  formatRoomScheduleWeekday,
  formatRoomScheduleWeekdayShort,
  getLocalDateString,
  getRoomScheduleDaySummary,
  getRoomScheduleNowPosition,
  getRoomScheduleTimelineMeta,
  getRoomScheduleTodayLabel,
  type RoomScheduleRoom,
  type RoomScheduleBookingDisplayStatus,
} from "./room-schedule.helpers";

const statusColors: Record<
  ProcedureRoomStatus,
  { bg: string; color: string; border: string }
> = {
  Available: { bg: "#dcfce7", color: "#166534", border: "#bbf7d0" },
  Occupied: { bg: "#dbeafe", color: "#1e40af", border: "#bfdbfe" },
  Maintenance: { bg: "#fef3c7", color: "#92400e", border: "#fde68a" },
  Cleaning: { bg: "#ede9fe", color: "#5b21b6", border: "#ddd6fe" },
  Reserved: { bg: "#fce7f3", color: "#9d174d", border: "#fbcfe8" },
};

const bookingColors: Record<
  RoomScheduleBookingDisplayStatus,
  { bg: string; color: string; border: string }
> = {
  Scheduled: {
    bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)",
    color: "var(--brand-primary)",
    border: "var(--brand-primary)",
  },
  "Pre-Op": {
    bg: "rgba(124,58,237,0.12)",
    color: "#7c3aed",
    border: "#7c3aed",
  },
  Engaged: {
    bg: "rgba(37,99,235,0.12)",
    color: "#2563eb",
    border: "#2563eb",
  },
  Cancelled: {
    bg: "rgba(239,68,68,0.10)",
    color: "#ef4444",
    border: "#ef4444",
  },
  "Not Available": {
    bg: "rgba(217,119,6,0.12)",
    color: "#d97706",
    border: "#d97706",
  },
  "Checked Out": {
    bg: "rgba(22,163,74,0.10)",
    color: "#16a34a",
    border: "#16a34a",
  },
};

const legendStatuses: RoomScheduleBookingDisplayStatus[] = [
  "Scheduled",
  "Engaged",
  "Checked Out",
  "Cancelled",
];

const typeIcons: Record<ProcedureRoomType, string> = {
  OT: "\uD83D\uDD34",
  "Minor OT": "\uD83D\uDFE0",
  "Procedure Room": "\uD83D\uDFE1",
  Consultation: "\uD83D\uDFE2",
  Ward: "\uD83D\uDD35",
  ICU: "\u26AA",
  "Cath Lab": "\uD83D\uDFE3",
  "Endoscopy Suite": "\uD83D\uDFE4",
  Recovery: "\uD83D\uDCA4",
};

function getBookingPosition(
  booking: { startTime: string; endTime: string },
  startHour: number,
  endHour: number,
) {
  const totalMinutes = (endHour - startHour) * 60;
  const [bookingStartHour, bookingStartMinute] = booking.startTime
    .split(":")
    .map(Number);
  const [bookingEndHour, bookingEndMinute] = booking.endTime
    .split(":")
    .map(Number);
  const startMinutes = Math.max(
    0,
    (bookingStartHour - startHour) * 60 + bookingStartMinute,
  );
  const endMinutes = Math.min(
    totalMinutes,
    (bookingEndHour - startHour) * 60 + bookingEndMinute,
  );
  const left = (startMinutes / totalMinutes) * 100;
  const width = ((endMinutes - startMinutes) / totalMinutes) * 100;

  return { left: `${left}%`, width: `${Math.max(width, 2)}%` };
}

export function RoomSchedulePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  // The schedule shows the header branch's rooms plus shared rooms.
  const activeBranchId = activeBranch?.id ?? null;
  // Reached from Procedure Master or Hospital Infrastructure; room links stay
  // in that section.
  const { basePath: roomsBasePath, sectionLabel } = useRoomsSection();

  const todayDate = useMemo(() => getLocalDateString(), []);
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [typeFilter, setTypeFilter] = useState<ProcedureRoomType | "all">(
    "all",
  );
  const [viewMode, setViewMode] = useState<"timeline" | "list">("timeline");
  const [hoveredBooking, setHoveredBooking] = useState<string | null>(null);
  const [scheduleRooms, setScheduleRooms] = useState<RoomScheduleRoom[]>([]);

  useEffect(() => {
    let cancelled = false;

    const loadSchedule = async () => {
      try {
        const response = await procedureRoomsService.getSchedule({
          date: selectedDate,
          type: typeFilter,
          branchId: activeBranchId,
        });

        if (!cancelled) {
          setScheduleRooms(buildRoomScheduleRooms(response.rooms));
        }
      } catch (error) {
        if (!cancelled) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load room schedule",
          );
        }
      }
    };

    void loadSchedule();

    return () => {
      cancelled = true;
    };
  }, [activeBranchId, selectedDate, typeFilter]);

  const adjustDate = (days: number) => {
    const date = new Date(`${selectedDate}T00:00:00`);
    date.setDate(date.getDate() + days);
    setSelectedDate(getLocalDateString(date));
  };

  const { globalStart, globalEnd, timeSlotLabels } = useMemo(
    () => getRoomScheduleTimelineMeta(scheduleRooms),
    [scheduleRooms],
  );
  const daySummary = useMemo(
    () => getRoomScheduleDaySummary(scheduleRooms),
    [scheduleRooms],
  );
  const isToday = selectedDate === todayDate;
  const nowPosition = useMemo(
    () => getRoomScheduleNowPosition(globalStart, globalEnd, new Date()),
    [globalEnd, globalStart],
  );

  return (
    <>
      <PageHeader
        title="Room Schedule"
        breadcrumbs={[
          { label: sectionLabel },
          { label: "Rooms", onClick: () => navigateTo(roomsBasePath) },
          { label: "Schedule" },
        ]}
        actions={[
          {
            label: "Manage Rooms",
            icon: DoorOpen,
            onClick: () => navigateTo(roomsBasePath),
            variant: "outline" as const,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="flex flex-col gap-3 p-3 md:p-4 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <button
                onClick={() => adjustDate(-1)}
                className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-500 dark:text-zinc-400 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 min-w-0 flex-1 sm:flex-initial sm:min-w-[220px] justify-center">
                <Calendar className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 shrink-0" />
                <span
                  className="text-sm text-gray-900 dark:text-white truncate hidden sm:inline"
                  style={{ fontWeight: 500 }}
                >
                  {formatRoomScheduleWeekday(selectedDate)}
                </span>
                <span
                  className="text-sm text-gray-900 dark:text-white truncate sm:hidden"
                  style={{ fontWeight: 500 }}
                >
                  {formatRoomScheduleWeekdayShort(selectedDate)}
                </span>
                {isToday && (
                  <Badge
                    className="text-[0.5625rem] px-1.5 py-0 border-0 shrink-0"
                    style={{ backgroundColor: "#dcfce7", color: "#166534" }}
                  >
                    Today
                  </Badge>
                )}
              </div>
              <button
                onClick={() => adjustDate(1)}
                className="w-8 h-8 shrink-0 rounded-lg flex items-center justify-center hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-500 dark:text-zinc-400 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                onClick={() => setSelectedDate(todayDate)}
                className="px-2.5 py-1.5 shrink-0 rounded-lg text-xs text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 transition-colors"
                style={{ fontWeight: 500 }}
              >
                Today
              </button>
            </div>

            <Select
              value={typeFilter}
              onValueChange={(value) =>
                setTypeFilter(value as ProcedureRoomType | "all")
              }
            >
              <SelectTrigger className="w-full sm:w-[150px] h-9 text-sm">
                <SelectValue placeholder="Room Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Types</SelectItem>
                {ROOM_SCHEDULE_ROOM_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto">
              {[
                {
                  label: "Procedure Master",
                  value: daySummary.totalBookings,
                  color: "var(--brand-primary)",
                },
                {
                  label: "Engaged",
                  value: daySummary.engaged,
                  color: "#2563eb",
                },
                {
                  label: "Checked Out",
                  value: daySummary.checkedOut,
                  color: "#16a34a",
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="flex items-center gap-1 px-2 py-1 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 text-xs shrink-0"
                >
                  <div
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: stat.color }}
                  />
                  <span className="text-gray-500 dark:text-zinc-400 hidden md:inline">
                    {stat.label}:
                  </span>
                  <span
                    className="text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {stat.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden self-start sm:self-auto">
              <button
                onClick={() => setViewMode("timeline")}
                className={`px-2.5 py-1.5 text-xs flex items-center gap-1.5 transition-colors ${
                  viewMode === "timeline"
                    ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                    : "text-gray-500 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
                }`}
                style={viewMode === "timeline" ? { fontWeight: 500 } : {}}
              >
                <LayoutGrid className="w-3.5 h-3.5" />{" "}
                <span className="hidden sm:inline">Timeline</span>
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`px-2.5 py-1.5 text-xs flex items-center gap-1.5 transition-colors border-l border-gray-200 dark:border-zinc-800 ${
                  viewMode === "list"
                    ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                    : "text-gray-500 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
                }`}
                style={viewMode === "list" ? { fontWeight: 500 } : {}}
              >
                <List className="w-3.5 h-3.5" />{" "}
                <span className="hidden sm:inline">List</span>
              </button>
            </div>
          </div>
        </div>

        {viewMode === "timeline" ? (
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="overflow-x-auto">
              <div className="flex border-b border-gray-200 dark:border-zinc-800 min-w-[700px]">
                <div className="w-[120px] md:w-[180px] shrink-0 px-2 md:px-4 py-2.5 bg-gray-50 dark:bg-zinc-900 border-r border-gray-200 dark:border-zinc-800">
                  <span
                    className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
                    style={{ fontWeight: 600 }}
                  >
                    Room
                  </span>
                </div>
                <div className="flex-1 relative">
                  <div className="flex">
                    {timeSlotLabels.map((label) => (
                      <div
                        key={label}
                        className="flex-1 text-center py-2.5 text-[0.625rem] text-gray-400 dark:text-zinc-500 border-r border-gray-100 dark:border-zinc-800/50 last:border-r-0"
                        style={{ fontWeight: 500 }}
                      >
                        {label}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {scheduleRooms.length === 0 ? (
                <div className="text-center py-16">
                  <DoorOpen className="w-10 h-10 text-gray-300 dark:text-zinc-600 mx-auto mb-3" />
                  <p
                    className="text-sm text-gray-500 dark:text-zinc-400"
                    style={{ fontWeight: 500 }}
                  >
                    No active rooms
                  </p>
                </div>
              ) : (
                scheduleRooms.map((room) => {
                  const roomStatusColor = statusColors[room.status];

                  return (
                    <div
                      key={room.id}
                      className="flex border-b border-gray-100 dark:border-zinc-800/50 last:border-b-0 hover:bg-gray-50/50 dark:hover:bg-zinc-900/30 transition-colors group min-w-[700px]"
                    >
                      <div
                        className="w-[120px] md:w-[180px] shrink-0 px-2 md:px-4 py-3 border-r border-gray-200 dark:border-zinc-800 cursor-pointer"
                        onClick={() => navigateTo(`${roomsBasePath}/${room.id}`)}
                      >
                        <div className="flex items-center gap-1.5 md:gap-2.5">
                          <span className="text-sm md:text-base">
                            {typeIcons[room.type] || "\uD83C\uDFE5"}
                          </span>
                          <div className="min-w-0">
                            <p
                              className="text-[0.6875rem] md:text-xs text-gray-900 dark:text-white truncate group-hover:text-[var(--brand-primary)] transition-colors"
                              style={{ fontWeight: 500 }}
                            >
                              {room.name}
                            </p>
                            <div className="flex items-center gap-1 md:gap-1.5 mt-0.5">
                              <Badge
                                className="text-[0.4375rem] md:text-[0.5rem] px-1 py-0 border-0"
                                style={{
                                  backgroundColor: roomStatusColor.bg,
                                  color: roomStatusColor.color,
                                }}
                              >
                                {room.status}
                              </Badge>
                              <span className="text-[0.5625rem] md:text-[0.625rem] text-gray-400 dark:text-zinc-500 hidden md:inline">
                                {room.floor}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="flex-1 relative py-1.5">
                        <div className="absolute inset-0 flex">
                          {timeSlotLabels.map((label) => (
                            <div
                              key={label}
                              className="flex-1 border-r border-gray-100 dark:border-zinc-800/30 last:border-r-0"
                            />
                          ))}
                        </div>

                        {isToday && nowPosition !== null && (
                          <div
                            className="absolute top-0 bottom-0 w-px bg-red-500 z-10"
                            style={{ left: `${nowPosition}%` }}
                          >
                            <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-2 h-2 bg-red-500 rounded-full" />
                          </div>
                        )}

                        {(() => {
                          const [roomStartHour] = room.operatingHours.start
                            .split(":")
                            .map(Number);
                          const [roomEndHour] = room.operatingHours.end
                            .split(":")
                            .map(Number);
                          const totalMinutes = (globalEnd - globalStart) * 60;
                          const operatingStart = Math.max(
                            0,
                            (((roomStartHour - globalStart) * 60) /
                              totalMinutes) *
                              100,
                          );
                          const operatingEnd = Math.min(
                            100,
                            (((roomEndHour - globalStart) * 60) /
                              totalMinutes) *
                              100,
                          );

                          return (
                            <>
                              {operatingStart > 0 && (
                                <div
                                  className="absolute top-0 bottom-0 bg-gray-100/60 dark:bg-zinc-800/30"
                                  style={{
                                    left: "0%",
                                    width: `${operatingStart}%`,
                                  }}
                                />
                              )}
                              {operatingEnd < 100 && (
                                <div
                                  className="absolute top-0 bottom-0 bg-gray-100/60 dark:bg-zinc-800/30"
                                  style={{
                                    left: `${operatingEnd}%`,
                                    width: `${100 - operatingEnd}%`,
                                  }}
                                />
                              )}
                            </>
                          );
                        })()}

                        {room.bookings.map((booking) => {
                          const position = getBookingPosition(
                            booking,
                            globalStart,
                            globalEnd,
                          );
                          const bookingColor =
                            bookingColors[booking.displayStatus];
                          const isHovered = hoveredBooking === booking.id;
                          const leftPercent = parseFloat(position.left);
                          const tooltipOnRight = leftPercent < 60;

                          return (
                            <div
                              key={booking.id}
                              style={{
                                position: "absolute",
                                top: "4px",
                                bottom: "4px",
                                left: position.left,
                                width: position.width,
                              }}
                            >
                              <div
                                className="h-full rounded-md px-2 flex items-center overflow-hidden cursor-pointer transition-all"
                                style={{
                                  backgroundColor: bookingColor.bg,
                                  borderLeft: `3px solid ${bookingColor.border}`,
                                  boxShadow: isHovered
                                    ? `0 2px 8px color-mix(in srgb, ${bookingColor.color} 19%, transparent)`
                                    : "none",
                                }}
                                onMouseEnter={() => setHoveredBooking(booking.id)}
                                onMouseLeave={() => setHoveredBooking(null)}
                              >
                                <div className="min-w-0 flex-1">
                                  <p
                                    className="text-[0.625rem] truncate"
                                    style={{
                                      color: bookingColor.color,
                                      fontWeight: 500,
                                    }}
                                  >
                                    {booking.procedureName}
                                  </p>
                                  <p
                                    className="text-[0.5625rem] truncate opacity-70"
                                    style={{ color: bookingColor.color }}
                                  >
                                    {booking.startTime}&ndash;{booking.endTime}
                                  </p>
                                </div>
                              </div>

                              {isHovered && (
                                <div
                                  className="hidden md:block absolute z-50 w-56 p-3 rounded-lg shadow-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900"
                                  style={{
                                    top: "calc(100% + 4px)",
                                    ...(tooltipOnRight
                                      ? { left: "0" }
                                      : { right: "0" }),
                                  }}
                                >
                                  <p
                                    className="text-xs text-gray-900 dark:text-white mb-1.5"
                                    style={{ fontWeight: 600 }}
                                  >
                                    {booking.procedureName}
                                  </p>
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                                      <Clock className="w-3 h-3 shrink-0" />
                                      <span>
                                        {booking.startTime} &ndash;{" "}
                                        {booking.endTime}
                                      </span>
                                      <Badge
                                        className="text-[0.5rem] px-1 py-0 border-0"
                                        style={{
                                          backgroundColor: bookingColor.bg,
                                          color: bookingColor.color,
                                        }}
                                      >
                                        {booking.displayStatus}
                                      </Badge>
                                    </div>
                                    <div className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                                      <Stethoscope className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        {booking.doctorName}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                                      <User className="w-3 h-3 shrink-0" />
                                      <span className="truncate">
                                        {booking.patientName}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {room.bookings.length === 0 && (
                          <div className="absolute inset-0 flex items-center justify-center">
                            <span className="text-[0.625rem] text-gray-300 dark:text-zinc-700">
                              No procedures
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 divide-y divide-gray-200 dark:divide-zinc-800">
            {scheduleRooms.map((room) => {
              const roomStatusColor = statusColors[room.status];
              const roomBookings = room.bookings;
              if (roomBookings.length === 0 && scheduleRooms.length > 4) {
                return null;
              }

              return (
                <div key={room.id} className="p-3 md:p-4">
                  <div className="flex items-start sm:items-center justify-between mb-3 gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base shrink-0">
                        {typeIcons[room.type] || "\uD83C\uDFE5"}
                      </span>
                      <div className="min-w-0">
                        <button
                          onClick={() => navigateTo(`${roomsBasePath}/${room.id}`)}
                          className="text-sm text-gray-900 dark:text-white hover:text-[var(--brand-primary)] transition-colors truncate block"
                          style={{ fontWeight: 500 }}
                        >
                          {room.name}
                        </button>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate">
                          {/* A ward room says which ward it serves; an OPD
                              procedure room has none to name. */}
                          {room.type} &middot; {room.floor}, {room.building}
                          {room.wardName ? `, ${room.wardName}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        className="text-[0.625rem] px-2 py-0.5 border-0"
                        style={{
                          backgroundColor: roomStatusColor.bg,
                          color: roomStatusColor.color,
                        }}
                      >
                        {room.status}
                      </Badge>
                      <span className="text-xs text-gray-400 dark:text-zinc-500 hidden sm:inline">
                        {roomBookings.length} procedure
                        {roomBookings.length !== 1 ? "s" : ""}
                      </span>
                    </div>
                  </div>

                  {roomBookings.length === 0 ? (
                    <p className="text-xs text-gray-400 dark:text-zinc-600 pl-0 sm:pl-8">
                      No procedures scheduled
                    </p>
                  ) : (
                    <div className="space-y-2 pl-0 sm:pl-8">
                      {roomBookings.map((booking) => {
                        const bookingColor =
                          bookingColors[booking.displayStatus];

                        return (
                          <div
                            key={booking.id}
                            className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-2.5 rounded-lg border border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30 gap-2"
                          >
                            <div className="flex items-start sm:items-center gap-3 min-w-0">
                              <div
                                className="w-0.5 h-8 rounded-full shrink-0 hidden sm:block"
                                style={{
                                  backgroundColor: bookingColor.border,
                                }}
                              />
                              <div
                                className="w-full h-0.5 rounded-full shrink-0 sm:hidden"
                                style={{
                                  backgroundColor: bookingColor.border,
                                }}
                              />
                            </div>
                            <div className="flex-1 min-w-0">
                              <p
                                className="text-xs text-gray-900 dark:text-white"
                                style={{ fontWeight: 500 }}
                              >
                                {booking.procedureName}
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  {booking.startTime} &ndash; {booking.endTime}
                                </span>
                                <span className="hidden sm:inline">
                                  &middot;
                                </span>
                                <span className="flex items-center gap-1">
                                  <Stethoscope className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {booking.doctorName}
                                  </span>
                                </span>
                                <span className="hidden sm:inline">
                                  &middot;
                                </span>
                                <span className="truncate">
                                  {booking.patientName}
                                </span>
                              </div>
                            </div>
                            <Badge
                              className="text-[0.625rem] px-2 py-0.5 border-0 shrink-0 self-start sm:self-auto"
                              style={{
                                backgroundColor: bookingColor.bg,
                                color: bookingColor.color,
                              }}
                            >
                              {booking.displayStatus}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {scheduleRooms.every((room) => room.bookings.length === 0) && (
              <div className="text-center py-16">
                <Calendar className="w-10 h-10 text-gray-300 dark:text-zinc-600 mx-auto mb-3" />
                <p
                  className="text-sm text-gray-500 dark:text-zinc-400"
                  style={{ fontWeight: 500 }}
                >
                  No procedures scheduled
                </p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  No rooms have bookings for{" "}
                  {getRoomScheduleTodayLabel(selectedDate)}
                </p>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1">
          <span
            className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
            style={{ fontWeight: 600 }}
          >
            Status:
          </span>
          {legendStatuses.map((status) => {
            const colorSet = bookingColors[status];

            return (
            <div
              key={status}
              className="flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400"
            >
              <div
                className="w-3 h-2 rounded-sm"
                style={{
                  backgroundColor: colorSet.bg,
                  borderLeft: `2px solid ${colorSet.color}`,
                }}
              />
              {status}
            </div>
            );
          })}
          <span className="text-gray-300 dark:text-zinc-700 hidden sm:inline">
            |
          </span>
          <div className="flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            <div className="w-3 h-2 rounded-sm bg-gray-100 dark:bg-zinc-800/30" />
            Outside operating hours
          </div>
          {isToday && (
            <>
              <span className="text-gray-300 dark:text-zinc-700 hidden sm:inline">
                |
              </span>
              <div className="flex items-center gap-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                <div className="w-1.5 h-1.5 rounded-full bg-red-500" />
                Current time
              </div>
            </>
          )}
        </div>
      </div>
    </>
  );
}
