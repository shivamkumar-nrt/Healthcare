import { z } from "zod";

export interface QuickBookSession {
  day: string;
  startTime: string;
  endTime: string;
  slotDuration: number;
  type: string;
  status: string;
  /** Which weeks it runs; absent means every week. */
  frequency?: string | null;
  /** Gaps inside the sitting that take no bookings. */
  breaks?: Array<{ startTime: string; endTime: string }> | null;
}

export interface QuickBookDoctorSchedule {
  doctorId: string;
  doctorName: string;
  department: string;
  departmentId?: string;
  specialization: string;
  color: string;
  branchId?: string;
  /** `yyyy-mm-dd` the schedule was made, which anchors alternate weeks. */
  anchorDate?: string | null;
  sessions: QuickBookSession[];
}

export interface QuickBookSlot {
  time: string;
  endTime: string;
  type: string;
  label: string;
}

export interface TimelineAppointmentLike {
  id: string;
  doctorId: string;
  time: string;
  endTime: string;
}

export interface TimelineSlotEntry<TAppointment extends TimelineAppointmentLike> {
  slotId: string;
  doctorId: string;
  date: string;
  time: string;
  endTime: string;
  type: string;
  label: string;
  isBooked: boolean;
  appointments: TAppointment[];
  appointment: TAppointment | null;
}

export const quickBookAppointmentTypeOptions = [
  "In-Person Visit",
  "Phone Call",
  "Video Consultation",
] as const;

export function mapAppointmentTypeToVisitType(
  value: (typeof quickBookAppointmentTypeOptions)[number],
): string {
  if (value === "Phone Call" || value === "Video Consultation") {
    return "Teleconsultation";
  }

  return "OPD";
}

export const quickBookSchema = z.object({
  patientName: z.string().trim().min(2, "Patient name is required"),
  patientPhone: z
    .string()
    .trim()
    .min(10, "Phone number is required")
    .regex(/^[+\d\s()-]+$/, "Enter a valid phone number"),
  patientEmail: z
    .string()
    .trim()
    .email("Enter a valid email address")
    .or(z.literal("")),
  appointmentType: z.enum(quickBookAppointmentTypeOptions, {
    error: "Appointment type is required",
  }),
  doctorId: z.string().trim().min(1, "Doctor is required"),
  date: z.string().trim().min(1, "Date is required"),
  time: z.string().trim().min(1, "Time slot is required"),
  notes: z.string().trim().max(200, "Notes must be 200 characters or less"),
});

export type QuickBookFormValues = z.infer<typeof quickBookSchema>;

export function formatDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatDateKey(date: Date): string {
  return formatDateInputValue(date);
}

export function getDayNameFromDate(dateValue: string): string {
  return new Date(`${dateValue}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
  });
}

export function timeToMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function minutesToTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function formatTimeLabel(value: string): string {
  const [hours, minutes] = value.split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const normalizedHours = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
  return `${normalizedHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function getDiscreteSessionSlots(session: QuickBookSession): QuickBookSlot[] {
  if (!session.slotDuration || session.slotDuration <= 0) {
    return [];
  }

  const slots: QuickBookSlot[] = [];
  let currentMinute = timeToMinutes(session.startTime);
  const endMinute = timeToMinutes(session.endTime);

  while (currentMinute + session.slotDuration <= endMinute) {
    const slotEndMinute = currentMinute + session.slotDuration;
    const inBreak = (session.breaks ?? []).some(
      (item) =>
        currentMinute < timeToMinutes(item.endTime) &&
        slotEndMinute > timeToMinutes(item.startTime),
    );
    if (inBreak) {
      currentMinute += session.slotDuration;
      continue;
    }
    const time = minutesToTime(currentMinute);
    const slotEnd = minutesToTime(currentMinute + session.slotDuration);
    slots.push({
      time,
      endTime: slotEnd,
      type: session.type,
      label: formatTimeLabel(time),
    });
    currentMinute += session.slotDuration;
  }

  return slots;
}

/** Days since 1970-01-01 for a `yyyy-mm-dd`, read as a calendar date. */
function epochDay(isoDate: string): number {
  return Math.floor(
    Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) / 86_400_000,
  );
}

/** The Monday-based week a calendar date falls in, as a running number. */
function weekIndex(isoDate: string): number {
  return Math.floor((epochDay(isoDate) + 3) / 7);
}

/**
 * Whether a sitting with this frequency runs on a date: the same rule the
 * server books by (1st & 3rd / 2nd & 4th count that weekday in the month,
 * alternate counts weeks from the schedule's start).
 */
export function sessionRunsOnDate(
  frequency: string | null | undefined,
  isoDate: string,
  anchorIsoDate?: string | null,
): boolean {
  const occurrence = Math.ceil(Number(isoDate.slice(8, 10)) / 7);
  switch (frequency ?? "every_week") {
    case "first_third":
      return occurrence === 1 || occurrence === 3;
    case "second_fourth":
      return occurrence === 2 || occurrence === 4;
    case "alternate":
      return anchorIsoDate
        ? Math.abs(weekIndex(isoDate) - weekIndex(anchorIsoDate)) % 2 === 0
        : true;
    default:
      return true;
  }
}

export function getDoctorDaySlots(
  schedules: QuickBookDoctorSchedule[],
  doctorId: string,
  dateValue: string,
  visitType?: string,
): QuickBookSlot[] {
  if (!doctorId || !dateValue) {
    return [];
  }

  const selectedSchedule = schedules.find((schedule) => schedule.doctorId === doctorId);
  if (!selectedSchedule) {
    return [];
  }

  const selectedDayName = getDayNameFromDate(dateValue);

  const slots = selectedSchedule.sessions
    .filter(
      (session) =>
        session.status === "active" &&
        session.day === selectedDayName &&
        (!visitType || session.type === visitType) &&
        sessionRunsOnDate(
          session.frequency,
          dateValue,
          selectedSchedule.anchorDate,
        ),
    )
    .flatMap((session) => getDiscreteSessionSlots(session));

  // A doctor can run overlapping sessions of different types on the same day -
  // an OPD and a Procedure session both 10:00-18:00, say - which produces the
  // same clock time twice. Callers select a slot by its time alone, so the
  // second one is unreachable and only serves to duplicate React keys. Keep the
  // first occurrence of each time.
  const seenTimes = new Set<string>();
  return slots.filter((slot) => {
    if (seenTimes.has(slot.time)) {
      return false;
    }
    seenTimes.add(slot.time);
    return true;
  });
}

export function buildDoctorTimelineEntries<TAppointment extends TimelineAppointmentLike>(
  schedules: QuickBookDoctorSchedule[],
  doctorId: string,
  dateValue: string,
  appointments: TAppointment[],
  visitType?: string,
): TimelineSlotEntry<TAppointment>[] {
  const appointmentsByTime = new Map<string, TAppointment[]>();

  appointments
    .filter((appointment) => appointment.doctorId === doctorId)
    .sort((left, right) => timeToMinutes(left.time) - timeToMinutes(right.time))
    .forEach((appointment) => {
      const existingAppointments = appointmentsByTime.get(appointment.time) ?? [];
      existingAppointments.push(appointment);
      appointmentsByTime.set(appointment.time, existingAppointments);
    });

  const slots = getDoctorDaySlots(schedules, doctorId, dateValue, visitType);
  const slotAppointmentsByTime = new Map<string, TAppointment[]>(
    slots.map((slot) => [slot.time, [...(appointmentsByTime.get(slot.time) ?? [])]]),
  );

  /*
   * A booking whose start is not a slot start (12:30 on a 20-minute grid of
   * 12:20, 12:40 …, a slot length changed after booking, a desk booking at a
   * custom time) used to match nothing and vanished from the grid while the
   * side list still showed it. It goes into the slot that contains its start;
   * one outside every slot (outside the doctor's hours) gets its own row.
   */
  const strays: TAppointment[][] = [];
  appointmentsByTime.forEach((timeAppointments, time) => {
    if (slotAppointmentsByTime.has(time)) return;
    const startMinutes = timeToMinutes(time);
    const container = slots.find(
      (slot) =>
        timeToMinutes(slot.time) <= startMinutes &&
        startMinutes < timeToMinutes(slot.endTime),
    );
    if (container) {
      slotAppointmentsByTime.get(container.time)?.push(...timeAppointments);
    } else {
      strays.push(timeAppointments);
    }
  });

  const slotEntries = slots.map((slot, index) => {
    const slotAppointments = (slotAppointmentsByTime.get(slot.time) ?? []).sort(
      (left, right) => timeToMinutes(left.time) - timeToMinutes(right.time),
    );
    const appointment = slotAppointments[0] ?? null;
    return {
      slotId: `${doctorId}-${dateValue}-${slot.time}-${index}`,
      doctorId,
      date: dateValue,
      time: slot.time,
      endTime: slot.endTime,
      type: slot.type,
      label: slot.label,
      isBooked: slotAppointments.length > 0,
      appointments: slotAppointments,
      appointment,
    };
  });

  const strayEntries = strays.map((timeAppointments, index) => {
    const first = timeAppointments[0];
    return {
      slotId: `${doctorId}-${dateValue}-${first.time}-extra-${index}`,
      doctorId,
      date: dateValue,
      time: first.time,
      endTime: first.endTime,
      type: slots[0]?.type ?? "OPD",
      label: formatTimeLabel(first.time),
      isBooked: true,
      appointments: timeAppointments,
      appointment: first,
    };
  });

  return [...slotEntries, ...strayEntries].sort(
    (left, right) => timeToMinutes(left.time) - timeToMinutes(right.time),
  );
}

export function getAvailableQuickBookSlots(
  schedules: QuickBookDoctorSchedule[],
  doctorId: string,
  dateValue: string,
): QuickBookSlot[] {
  return getDoctorDaySlots(schedules, doctorId, dateValue);
}
