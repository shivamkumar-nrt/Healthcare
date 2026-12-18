export type BookingSlotLike = {
  startTime: string;
  endTime: string;
};

export type BookingSlotSection<T extends BookingSlotLike> = {
  id: string;
  label: string;
  slots: T[];
};

function timeToMinutes(value: string): number {
  const [hoursRaw = "0", minutesRaw = "0"] = value.split(":");
  const hours = Number.parseInt(hoursRaw, 10);
  const minutes = Number.parseInt(minutesRaw, 10);

  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
    return 0;
  }

  return hours * 60 + minutes;
}

function labelFromStartTime(value: string): string {
  const hour = Math.floor(timeToMinutes(value) / 60);

  if (hour < 12) {
    return "Morning";
  }

  if (hour < 17) {
    return "Afternoon";
  }

  return "Evening";
}

export function buildBookingSlotSections<T extends BookingSlotLike>(
  slots: T[],
): BookingSlotSection<T>[] {
  if (!slots.length) {
    return [];
  }

  const sortedSlots = [...slots].sort(
    (left, right) =>
      timeToMinutes(left.startTime) - timeToMinutes(right.startTime),
  );
  const daySlots = sortedSlots.filter(
    (slot) => timeToMinutes(slot.startTime) < 17 * 60,
  );
  const eveningSlots = sortedSlots.filter(
    (slot) => timeToMinutes(slot.startTime) >= 17 * 60,
  );

  if (daySlots.length > 0 && eveningSlots.length > 0) {
    return [
      {
        id: "day-1",
        label: labelFromStartTime(daySlots[0].startTime),
        slots: daySlots,
      },
      {
        id: "evening-1",
        label: "Evening",
        slots: eveningSlots,
      },
    ];
  }

  const groupedSlots: T[][] = [];
  for (const slot of sortedSlots) {
    const currentGroup = groupedSlots[groupedSlots.length - 1];
    if (!currentGroup) {
      groupedSlots.push([slot]);
      continue;
    }

    const previousSlot = currentGroup[currentGroup.length - 1];
    const gapMinutes =
      timeToMinutes(slot.startTime) - timeToMinutes(previousSlot.endTime);

    if (gapMinutes > 60) {
      groupedSlots.push([slot]);
      continue;
    }

    currentGroup.push(slot);
  }

  const labelCounts = new Map<string, number>();

  return groupedSlots.map((group) => {
    const baseLabel = labelFromStartTime(group[0].startTime);
    const nextCount = (labelCounts.get(baseLabel) ?? 0) + 1;
    labelCounts.set(baseLabel, nextCount);

    return {
      id: `${baseLabel.toLowerCase()}-${nextCount}`,
      label: nextCount === 1 ? baseLabel : `${baseLabel} ${nextCount}`,
      slots: group,
    };
  });
}
