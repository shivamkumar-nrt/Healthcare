import type {
  ProcedureRoomBooking,
  ProcedureRoomScheduleItem,
  ProcedureRoomType,
  ProcedureWorkflowRoomStatus,
} from "@/services/procedure-rooms.service";

export const ROOM_SCHEDULE_ROOM_TYPES: ProcedureRoomType[] = [
  "OT",
  "Minor OT",
  "Procedure Room",
  "Consultation",
  "Ward",
  "ICU",
  "Cath Lab",
  "Endoscopy Suite",
  "Recovery",
];

export type RoomScheduleBookingDisplayStatus = ProcedureWorkflowRoomStatus;

export type RoomScheduleBooking = ProcedureRoomBooking & {
  displayStatus: RoomScheduleBookingDisplayStatus;
};

export type RoomScheduleRoom = Omit<ProcedureRoomScheduleItem, "bookings"> & {
  bookings: RoomScheduleBooking[];
};

export function getLocalDateString(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000)
    .toISOString()
    .slice(0, 10);
}

export function formatRoomScheduleWeekday(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatRoomScheduleWeekdayShort(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

export function getRoomScheduleTodayLabel(value: string) {
  return formatRoomScheduleWeekday(value);
}

/**
 * The label a booking shows. The workflow statuses are already the words the
 * desk reads (Engaged, Checked Out, Not Available), so this is the identity —
 * kept as one place to translate should a wire value ever diverge again.
 */
export function normalizeRoomScheduleBookingStatus(
  status: ProcedureWorkflowRoomStatus,
): RoomScheduleBookingDisplayStatus {
  return status;
}

export function buildRoomScheduleRooms(
  rooms: ProcedureRoomScheduleItem[],
): RoomScheduleRoom[] {
  return rooms.map((room) => ({
    ...room,
    bookings: [...room.bookings]
      .sort((left, right) => left.startTime.localeCompare(right.startTime))
      .map((booking) => ({
        ...booking,
        displayStatus: normalizeRoomScheduleBookingStatus(booking.status),
      })),
  }));
}

export function getRoomScheduleTimelineMeta(rooms: RoomScheduleRoom[]) {
  let minHour = 24;
  let maxHour = 0;

  rooms.forEach((room) => {
    const [startHour] = room.operatingHours.start.split(":").map(Number);
    const [endHour] = room.operatingHours.end.split(":").map(Number);
    if (startHour < minHour) {
      minHour = startHour;
    }
    if (endHour > maxHour) {
      maxHour = endHour;
    }
  });

  if (minHour >= maxHour) {
    minHour = 7;
    maxHour = 22;
  }

  const timeSlotLabels: string[] = [];
  for (let hour = minHour; hour <= maxHour; hour += 1) {
    timeSlotLabels.push(`${hour.toString().padStart(2, "0")}:00`);
  }

  return { globalStart: minHour, globalEnd: maxHour, timeSlotLabels };
}

export function getRoomScheduleDaySummary(rooms: RoomScheduleRoom[]) {
  let totalBookings = 0;
  let engaged = 0;
  let checkedOut = 0;

  rooms.forEach((room) => {
    totalBookings += room.bookings.length;
    engaged += room.bookings.filter(
      (booking) => booking.displayStatus === "Engaged",
    ).length;
    checkedOut += room.bookings.filter(
      (booking) => booking.displayStatus === "Checked Out",
    ).length;
  });

  return { totalBookings, engaged, checkedOut };
}

export function getRoomScheduleNowPosition(
  globalStart: number,
  globalEnd: number,
  now: Date,
) {
  const totalMinutes = (globalEnd - globalStart) * 60;
  if (totalMinutes <= 0) {
    return null;
  }

  const nowMinutes = (now.getHours() - globalStart) * 60 + now.getMinutes();
  if (nowMinutes < 0 || nowMinutes > totalMinutes) {
    return null;
  }

  return (nowMinutes / totalMinutes) * 100;
}
