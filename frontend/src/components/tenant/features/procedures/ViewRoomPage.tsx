"use client";

// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Edit,
  Copy,
  DoorOpen,
  Clock,
  AlertTriangle,
  Users,
  ChevronLeft,
  ChevronRight,
  CheckCircle,
  Calendar,
  SprayCan,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  procedureRoomsService,
  type ProcedureRoomBooking,
  type ProcedureRoomDetail,
  type ProcedureRoomStatus,
} from "@/services/procedure-rooms.service";
import { toast } from "sonner";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { useAuth } from "@/contexts/AuthContext";
import { useRoomsSection } from "./use-rooms-section";

const statusConfig: Record<
  ProcedureRoomStatus,
  { label: string; bg: string; color: string }
> = {
  Available: { label: "Available", bg: "#dcfce7", color: "#166534" },
  Occupied: { label: "Occupied", bg: "#dbeafe", color: "#1e40af" },
  Maintenance: { label: "Maintenance", bg: "#fef3c7", color: "#92400e" },
  Cleaning: { label: "Cleaning", bg: "#ede9fe", color: "#5b21b6" },
  Reserved: { label: "Reserved", bg: "#fce7f3", color: "#9d174d" },
};

const bookingStatusColors: Record<string, string> = {
  Scheduled: "var(--cal-status-scheduled)",
  "Pre-Op": "var(--cal-status-pre-op)",
  Engaged: "var(--cal-status-engaged)",
  Cancelled: "var(--cal-status-cancelled)",
  "Not Available": "var(--cal-status-not-available)",
  "Checked Out": "var(--cal-status-checked-out)",
};

function formatDate(d?: string | null) {
  if (!d) return "N/A";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function getLocalDateString(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 10);
}

function formatWeekday(d: string) {
  return new Date(d).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

function generateTimeSlots(start: string, end: string): string[] {
  const slots: string[] = [];
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  let h = sh;
  let m = sm;
  while (h < eh || (h === eh && m < em)) {
    slots.push(`${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`);
    m += 30;
    if (m >= 60) {
      m = 0;
      h++;
    }
  }
  return slots;
}

function getBookingPosition(
  booking: ProcedureRoomBooking,
  startHour: number,
  totalMinutes: number,
) {
  const [bsh, bsm] = booking.startTime.split(":").map(Number);
  const [beh, bem] = booking.endTime.split(":").map(Number);
  const startMin = (bsh - startHour) * 60 + bsm;
  const endMin = (beh - startHour) * 60 + bem;
  const left = (startMin / totalMinutes) * 100;
  const width = ((endMin - startMin) / totalMinutes) * 100;
  return {
    left: `${Math.max(0, left)}%`,
    width: `${Math.min(width, 100 - left)}%`,
  };
}

export function ViewRoomPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canUpdate = can("procedure.rooms", "update");
  const canCreate = can("procedure.rooms", "create");
  // Opened from Procedure Master (OPD rooms) or Hospital Infrastructure (ward
  // rooms); stay in that section.
  const {
    basePath: roomsBasePath,
    // Editing and duplicating are Hospital Infrastructure's, wherever the
    // room was opened from: that is where a room's floor and ward live.
    managePath,
    canManageHere,
    sectionLabel,
  } = useRoomsSection();

  const todayDate = useMemo(() => getLocalDateString(), []);
  const [selectedDate, setSelectedDate] = useState(todayDate);
  const [room, setRoom] = useState<ProcedureRoomDetail | null>(null);
  const [weekBookingCounts, setWeekBookingCounts] = useState<
    Record<string, number>
  >({});
  const [loading, setLoading] = useState(true);

  const weekDays = useMemo(() => {
    const days: string[] = [];
    const center = new Date(selectedDate);
    for (let i = -1; i <= 5; i++) {
      const d = new Date(center);
      d.setDate(d.getDate() + i);
      days.push(getLocalDateString(d));
    }
    return days;
  }, [selectedDate]);

  useEffect(() => {
    let cancelled = false;

    const loadRoom = async () => {
      try {
        setLoading(true);
        const detail = await procedureRoomsService.getRoomById(id, {
          date: selectedDate,
        });
        if (!cancelled) {
          setRoom(detail);
        }
      } catch (error) {
        if (!cancelled) {
          setRoom(null);
          toast.error(
            error instanceof Error ? error.message : "Failed to load room",
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadRoom();

    return () => {
      cancelled = true;
    };
  }, [id, selectedDate]);

  // The schedule is branch-scoped, so the week strip asks in the room's own
  // branch; without it, a room opened from another branch would count zero.
  const roomBranchId = room?.branchId ?? null;

  useEffect(() => {
    let cancelled = false;

    const loadWeekCounts = async () => {
      try {
        const responses = await Promise.all(
          weekDays.map((date) =>
            procedureRoomsService.getSchedule({
              date,
              roomId: id,
              branchId: roomBranchId,
            }),
          ),
        );

        if (!cancelled) {
          const counts = weekDays.reduce<Record<string, number>>(
            (acc, date, index) => {
              acc[date] = responses[index]?.rooms[0]?.bookings.length ?? 0;
              return acc;
            },
            {},
          );
          setWeekBookingCounts(counts);
        }
      } catch {
        if (!cancelled) {
          setWeekBookingCounts({});
        }
      }
    };

    void loadWeekCounts();

    return () => {
      cancelled = true;
    };
  }, [id, roomBranchId, weekDays]);

  const adjustDate = (days: number) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() + days);
    setSelectedDate(getLocalDateString(d));
  };

  if (loading && !room) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!room) {
    return (
      <>
        <PageHeader
          title="Room Not Found"
          breadcrumbs={[
            { label: sectionLabel },
            { label: "Rooms", onClick: () => navigateTo(roomsBasePath) },
            { label: "Not Found" },
          ]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className="p-4 text-center py-20">
          <DoorOpen className="w-12 h-12 text-gray-300 dark:text-zinc-600 mx-auto mb-3" />
          <p className="text-sm text-gray-500 dark:text-zinc-400">
            Room not found.
          </p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => navigateTo(roomsBasePath)}
          >
            Back to Rooms
          </Button>
        </div>
      </>
    );
  }

  const sc = statusConfig[room.status];
  const equipIssues = room.equipment.filter((e) => e.status !== "Working");
  const timeSlots = generateTimeSlots(
    room.operatingHours.start,
    room.operatingHours.end,
  );
  const [startHour] = room.operatingHours.start.split(":").map(Number);
  const [endHour] = room.operatingHours.end.split(":").map(Number);
  const totalMinutes = (endHour - startHour) * 60;
  const dateBookings = room.bookings;

  return (
    <>
      <PageHeader
        title={room.name}
        breadcrumbs={[
          { label: sectionLabel },
          { label: "Rooms", onClick: () => navigateTo(roomsBasePath) },
          { label: room.name },
        ]}
        actions={[
          ...(canManageHere && canCreate
            ? [
                {
                  label: "Duplicate",
                  icon: Copy,
                  onClick: () =>
                    navigateTo(`${managePath}/${room.id}/duplicate`),
                  variant: "outline" as const,
                },
              ]
            : []),
          ...(canUpdate
            ? [
                {
                  label: "Edit Room",
                  icon: Edit,
                  onClick: () => navigateTo(`${managePath}/${room.id}/edit`),
                  variant: "outline" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${room.code} · ${room.type}`}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-xl bg-white dark:bg-zinc-950 divide-y divide-gray-200 dark:divide-zinc-800">
          <div className="p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div
                  className="w-14 h-14 rounded-xl flex items-center justify-center text-2xl"
                  style={{ backgroundColor: sc.bg }}
                >
                  <DoorOpen className="w-7 h-7" style={{ color: sc.color }} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2
                      className="text-lg text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {room.name}
                    </h2>
                    <Badge
                      className="text-[0.625rem] px-2 py-0.5 border-0"
                      style={{ backgroundColor: sc.bg, color: sc.color }}
                    >
                      {sc.label}
                    </Badge>
                    {!room.isActive && (
                      <Badge
                        variant="outline"
                        className="text-[0.625rem] px-1.5 py-0 border-red-200 dark:border-red-800 text-red-500"
                      >
                        Inactive
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                    {/* Where the room is, read straight down the Hospital
                        Infrastructure hierarchy. A room with no ward is an OPD
                        procedure room and says so, rather than going quiet. */}
                    {room.code} &middot; {room.type} &middot; {room.building}
                    {" › "}
                    {room.floor}
                    {" › "}
                    {room.wardName ?? "No ward (OPD room)"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  {
                    icon: Clock,
                    label: `${room.operatingHours.start} - ${room.operatingHours.end}`,
                  },
                  { icon: Users, label: `Capacity: ${room.capacity}` },
                  {
                    icon: Clock,
                    label: `${room.turnaroundTime}m turnaround`,
                  },
                ].map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 text-xs text-gray-600 dark:text-zinc-400"
                  >
                    <item.icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500" />
                    {item.label}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between mb-4">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Availability Timeline
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => adjustDate(-1)}
                  className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-400 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span
                  className="text-sm text-gray-700 dark:text-zinc-300 min-w-[120px] text-center"
                  style={{ fontWeight: 500 }}
                >
                  {formatWeekday(selectedDate)}
                </span>
                <button
                  onClick={() => adjustDate(1)}
                  className="w-7 h-7 rounded-md flex items-center justify-center hover:bg-gray-100 dark:hover:bg-zinc-800 text-gray-400 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="mb-6">
              <div className="flex justify-between mb-1">
                {timeSlots
                  .filter((_, i) => i % 2 === 0)
                  .map((slot) => (
                    <span
                      key={slot}
                      className="text-[0.625rem] text-gray-400 dark:text-zinc-500"
                    >
                      {slot}
                    </span>
                  ))}
              </div>
              <div className="relative h-12 bg-gray-100 dark:bg-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
                {timeSlots
                  .filter((_, i) => i % 2 === 0)
                  .map((slot, i) => (
                    <div
                      key={slot}
                      className="absolute top-0 bottom-0 border-l border-gray-200 dark:border-zinc-800"
                      style={{
                        left: `${((i * 60) / totalMinutes) * 100}%`,
                      }}
                    />
                  ))}
                {dateBookings.map((booking) => {
                  const pos = getBookingPosition(
                    booking,
                    startHour,
                    totalMinutes,
                  );
                  const color =
                    bookingStatusColors[booking.status] || "#6b7280";
                  return (
                    <div
                      key={booking.id}
                      className="absolute top-1.5 bottom-1.5 rounded-md flex items-center px-2 overflow-hidden cursor-pointer hover:opacity-90 transition-opacity"
                      style={{
                        left: pos.left,
                        width: pos.width,
                        backgroundColor: `color-mix(in srgb, ${color} 13%, transparent)`,
                        borderLeft: `3px solid ${color}`,
                      }}
                      title={`${booking.procedureName} (${booking.startTime} - ${booking.endTime})\n${booking.doctorName} - ${booking.patientName}`}
                    >
                      <span
                        className="text-[0.625rem] truncate"
                        style={{ color, fontWeight: 500 }}
                      >
                        {booking.procedureName}
                      </span>
                    </div>
                  );
                })}
                {dateBookings.length === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-xs text-gray-400 dark:text-zinc-500">
                    No bookings
                  </div>
                )}
              </div>
            </div>

            <div>
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Week Overview
              </h4>
              <div className="grid grid-cols-7 gap-1.5">
                {weekDays.map((day) => {
                  const dayBookings =
                    day === selectedDate
                      ? dateBookings.length
                      : weekBookingCounts[day] ?? 0;
                  const isSelected = day === selectedDate;
                  const isToday = day === todayDate;
                  return (
                    <button
                      key={day}
                      onClick={() => setSelectedDate(day)}
                      className={`p-2 rounded-lg text-center transition-colors border ${
                        isSelected
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5"
                          : "border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 hover:bg-gray-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      <p
                        className={`text-[0.625rem] ${
                          isToday
                            ? "text-[var(--brand-primary)]"
                            : "text-gray-500 dark:text-zinc-400"
                        }`}
                        style={isToday ? { fontWeight: 600 } : {}}
                      >
                        {new Date(day).toLocaleDateString("en-IN", {
                          weekday: "short",
                        })}
                      </p>
                      <p
                        className={`text-sm ${
                          isSelected
                            ? "text-[var(--brand-primary)]"
                            : "text-gray-900 dark:text-white"
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        {new Date(day).getDate()}
                      </p>
                      {dayBookings > 0 && (
                        <div className="flex items-center justify-center gap-0.5 mt-1">
                          {Array.from({
                            length: Math.min(dayBookings, 3),
                          }).map((_, i) => (
                            <div
                              key={i}
                              className="w-1 h-1 rounded-full bg-[var(--brand-primary)]"
                            />
                          ))}
                          {dayBookings > 3 && (
                            <span className="text-[0.5rem] text-[var(--brand-primary)] ml-0.5">
                              +{dayBookings - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {dateBookings.length > 0 && (
              <div className="mt-4 space-y-2">
                {dateBookings.map((booking) => {
                  const color =
                    bookingStatusColors[booking.status] || "#6b7280";
                  return (
                    <div
                      key={booking.id}
                      className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className="w-1 h-10 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <div>
                          <p
                            className="text-sm text-gray-900 dark:text-white"
                            style={{ fontWeight: 500 }}
                          >
                            {booking.procedureName}
                          </p>
                          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                            <span>
                              {booking.startTime} - {booking.endTime}
                            </span>
                            <span>&middot;</span>
                            <span>{booking.doctorName}</span>
                            <span>&middot;</span>
                            <span>{booking.patientName}</span>
                          </div>
                        </div>
                      </div>
                      <Badge
                        className="text-[0.625rem] px-2 py-0.5 border-0 shrink-0"
                        style={{ backgroundColor: `color-mix(in srgb, ${color} 8%, transparent)`, color }}
                      >
                        {booking.status}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h3
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Equipment ({room.equipment.length})
              </h3>
              {equipIssues.length > 0 && (
                <div className="flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span style={{ fontWeight: 500 }}>
                    {equipIssues.length} issue
                    {equipIssues.length > 1 ? "s" : ""}
                  </span>
                </div>
              )}
            </div>
            <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 dark:bg-zinc-900">
                    <th
                      className="text-left px-4 py-2.5 text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 500 }}
                    >
                      Equipment
                    </th>
                    <th
                      className="text-left px-4 py-2.5 text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 500 }}
                    >
                      Status
                    </th>
                    <th
                      className="text-left px-4 py-2.5 text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 500 }}
                    >
                      Last Maintenance
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
                  {room.equipment.map((equipment) => {
                    const eqColor =
                      equipment.status === "Working"
                        ? "#16a34a"
                        : equipment.status === "Needs Repair"
                          ? "#d97706"
                          : "#ef4444";
                    const eqBg =
                      equipment.status === "Working"
                        ? "#dcfce7"
                        : equipment.status === "Needs Repair"
                          ? "#fef3c7"
                          : "#fee2e2";
                    return (
                      <tr
                        key={equipment.id}
                        className="hover:bg-gray-50 dark:hover:bg-zinc-900/50"
                      >
                        <td
                          className="px-4 py-3 text-gray-700 dark:text-zinc-300"
                          style={{ fontWeight: 500 }}
                        >
                          {equipment.name}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            className="text-[0.625rem] px-2 py-0.5 border-0"
                            style={{ backgroundColor: eqBg, color: eqColor }}
                          >
                            {equipment.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-gray-500 dark:text-zinc-400">
                          {formatDate(equipment.lastMaintenance)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {room.features.length > 0 && (
            <div className="p-5">
              <h3
                className="text-sm text-gray-900 dark:text-white mb-3"
                style={{ fontWeight: 600 }}
              >
                Features & Amenities
              </h3>
              <div className="flex flex-wrap gap-2">
                {room.features.map((feature) => (
                  <Badge
                    key={feature}
                    variant="outline"
                    className="text-xs px-2.5 py-1 border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                  >
                    <CheckCircle className="w-3 h-3 mr-1.5 text-green-500" />
                    {feature}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="p-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {room.notes ? (
                <div>
                  <h4
                    className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                    style={{ fontWeight: 600 }}
                  >
                    Notes
                  </h4>
                  <p className="text-sm text-gray-600 dark:text-zinc-400">
                    {room.notes}
                  </p>
                </div>
              ) : (
                <div />
              )}
              <div className="grid grid-cols-2 gap-3">
                <InfoBlock
                  icon={SprayCan}
                  label="Last Cleaned"
                  value={formatDate(room.lastCleanedAt)}
                />
                <InfoBlock
                  icon={Wrench}
                  label="Next Maintenance"
                  value={formatDate(room.nextMaintenanceDate)}
                />
                <InfoBlock
                  icon={Calendar}
                  label="Created"
                  value={formatDate(room.createdAt)}
                />
                <InfoBlock
                  icon={DoorOpen}
                  label="Room ID"
                  value={room.id}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

function InfoBlock({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
      <div>
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{label}</p>
        <p
          className="text-sm text-gray-700 dark:text-zinc-300"
          style={{ fontWeight: 500 }}
        >
          {value}
        </p>
      </div>
    </div>
  );
}
