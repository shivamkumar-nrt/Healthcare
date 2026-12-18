import type { QuickBookSlot } from "./ScheduleCalendarQuickBookSidebar.helpers";

export interface AppointmentTimeSlotPickerState {
  kind: "missing-doctor" | "no-slots" | "ready";
  fieldMessage: string | null;
  submitErrorMessage: string;
}

export interface AppointmentTimeSlotPeriodGroups {
  morning: QuickBookSlot[];
  evening: QuickBookSlot[];
}

export interface AppointmentAvailabilityLike {
  startTime: string;
  endTime: string;
  visitType: string;
  availableCount: number;
  isAvailable: boolean;
}

export function getAppointmentTimeSlotPickerState(
  selectedDoctorId: string | undefined,
  availableSlots: QuickBookSlot[],
): AppointmentTimeSlotPickerState {
  if (!selectedDoctorId) {
    return {
      kind: "missing-doctor",
      fieldMessage: "Select doctor first",
      submitErrorMessage: "Select doctor first to see available slots",
    };
  }

  if (availableSlots.length === 0) {
    return {
      kind: "no-slots",
      fieldMessage: "No slots",
      submitErrorMessage: "No slots available for the selected date",
    };
  }

  return {
    kind: "ready",
    fieldMessage: null,
    submitErrorMessage: "Select an available slot",
  };
}

export function getSelectedAvailableSlot(
  availableSlots: QuickBookSlot[],
  selectedTime: string,
): QuickBookSlot | null {
  const normalizedSelectedTime = normalizeSlotTime(selectedTime);
  if (!normalizedSelectedTime) {
    return null;
  }

  return (
    availableSlots.find(
      (slot) => normalizeSlotTime(slot.time) === normalizedSelectedTime,
    ) ?? null
  );
}

export function groupAppointmentSlotsByPeriod(
  availableSlots: QuickBookSlot[],
): AppointmentTimeSlotPeriodGroups {
  return availableSlots.reduce<AppointmentTimeSlotPeriodGroups>(
    (groups, slot) => {
      const [hours, minutes] = normalizeSlotTime(slot.time)
        .split(":")
        .map(Number);
      const totalMinutes = hours * 60 + minutes;

      if (totalMinutes < 12 * 60) {
        groups.morning.push(slot);
      } else {
        groups.evening.push(slot);
      }

      return groups;
    },
    { morning: [], evening: [] },
  );
}

function toSlotLabel(value: string): string {
  const [hours, minutes] = normalizeSlotTime(value).split(":").map(Number);
  const period = hours >= 12 ? "PM" : "AM";
  const normalizedHours = hours === 0 ? 12 : hours > 12 ? hours - 12 : hours;
  return `${normalizedHours}:${String(minutes).padStart(2, "0")} ${period}`;
}

export function normalizeSlotTime(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  const [hours = "", minutes = ""] = trimmed.split(":");
  if (!hours || !minutes) {
    return trimmed;
  }
  return `${hours.padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}

function slotTimeToMinutes(value: string): number {
  const [hours, minutes] = normalizeSlotTime(value).split(":").map(Number);
  return hours * 60 + minutes;
}

function toLocalIsoDate(reference: Date): string {
  const month = `${reference.getMonth() + 1}`.padStart(2, "0");
  const day = `${reference.getDate()}`.padStart(2, "0");
  return `${reference.getFullYear()}-${month}-${day}`;
}

/**
 * Hides slots that have already finished, for the window before the availability
 * API resolves and raw schedule slots are rendered. The API applies the same rule
 * in the clinic's timezone and is authoritative; this only prevents a flash of
 * elapsed slots, so it deliberately uses browser-local time and never hides
 * anything outside the browser's own "today".
 *
 * `preservedTime` is kept regardless, so an existing booking being edited does not
 * lose its prefilled selection.
 */
export function filterElapsedScheduleSlots(params: {
  scheduleSlots: QuickBookSlot[];
  appointmentDate?: string | null;
  preservedTime?: string | null;
  reference?: Date;
}): QuickBookSlot[] {
  const {
    scheduleSlots,
    appointmentDate,
    preservedTime,
    reference = new Date(),
  } = params;

  if (!appointmentDate || appointmentDate !== toLocalIsoDate(reference)) {
    return scheduleSlots;
  }

  const nowMinutes = reference.getHours() * 60 + reference.getMinutes();
  const normalizedPreservedTime = normalizeSlotTime(preservedTime);

  return scheduleSlots.filter((slot) => {
    if (
      normalizedPreservedTime &&
      normalizeSlotTime(slot.time) === normalizedPreservedTime
    ) {
      return true;
    }

    return slotTimeToMinutes(slot.endTime) > nowMinutes;
  });
}

export function resolveAvailableAppointmentSlots(params: {
  scheduleSlots: QuickBookSlot[];
  availabilitySlots?: AppointmentAvailabilityLike[] | null;
  preservedTime?: string | null;
}): QuickBookSlot[] {
  const { scheduleSlots, availabilitySlots, preservedTime } = params;

  if (!availabilitySlots) {
    return scheduleSlots;
  }

  const resolvedSlots = availabilitySlots
    .filter((slot) => slot.isAvailable && slot.availableCount > 0)
    .map<QuickBookSlot>((slot) => ({
      time: normalizeSlotTime(slot.startTime),
      endTime: normalizeSlotTime(slot.endTime),
      type: slot.visitType,
      label: toSlotLabel(slot.startTime),
    }));

  const normalizedPreservedTime = normalizeSlotTime(preservedTime);
  if (
    normalizedPreservedTime &&
    !resolvedSlots.some((slot) => slot.time === normalizedPreservedTime)
  ) {
    const preservedAvailabilitySlot = availabilitySlots.find(
      (slot) => normalizeSlotTime(slot.startTime) === normalizedPreservedTime,
    );
    if (preservedAvailabilitySlot) {
      resolvedSlots.push({
        time: normalizeSlotTime(preservedAvailabilitySlot.startTime),
        endTime: normalizeSlotTime(preservedAvailabilitySlot.endTime),
        type: preservedAvailabilitySlot.visitType,
        label: toSlotLabel(preservedAvailabilitySlot.startTime),
      });
    } else {
      const preservedScheduleSlot = scheduleSlots.find(
        (slot) => normalizeSlotTime(slot.time) === normalizedPreservedTime,
      );
      if (preservedScheduleSlot) {
        resolvedSlots.push({
          ...preservedScheduleSlot,
          time: normalizeSlotTime(preservedScheduleSlot.time),
          endTime: normalizeSlotTime(preservedScheduleSlot.endTime),
        });
      }
    }
  }

  return resolvedSlots.sort(
    (left, right) => slotTimeToMinutes(left.time) - slotTimeToMinutes(right.time),
  );
}
