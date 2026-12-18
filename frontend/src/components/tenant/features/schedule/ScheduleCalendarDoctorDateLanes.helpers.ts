export interface DoctorDateLaneLabel {
  title: string;
  subtitle?: string;
}

export function addDaysToDate(input: Date, days: number): Date {
  const nextDate = new Date(input);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

export function buildDoctorDateLaneKeys(
  currentDate: Date,
  count: number,
): string[] {
  return Array.from({ length: count }, (_, index) => {
    const laneDate = addDaysToDate(currentDate, index);
    const year = laneDate.getFullYear();
    const month = String(laneDate.getMonth() + 1).padStart(2, "0");
    const day = String(laneDate.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  });
}

export function buildDoctorDateLaneLabel(
  date: Date,
  index: number,
): DoctorDateLaneLabel {
  if (index === 0) {
    return {
      title: "Today",
      subtitle: date.toLocaleDateString("en-IN", {
        weekday: "short",
        month: "short",
        day: "2-digit",
        year: "numeric",
      }),
    };
  }

  return {
    title: date.toLocaleDateString("en-IN", {
      weekday: "short",
      month: "short",
      day: "2-digit",
      year: "numeric",
    }),
    subtitle: date.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
    }),
  };
}

/**
 * A doctor's name, shortened to what a chip on a booking card can hold.
 *
 * "Dr. Richa Sharma" reads as "Richa". The honorific is the same on everyone,
 * and the chip fits roughly one word at the card's text size, so the part that
 * distinguishes people is the part that is kept. The full name goes in the
 * card's tooltip and its accessible name, so nothing is only ever abbreviated.
 *
 * Used by the week view, where a column is a day and holds the whole clinic's
 * bookings, so the card is the only thing that can say whose a booking is.
 */
export function formatDoctorChipName(doctorName: string): string {
  const withoutHonorific = doctorName
    .trim()
    .replace(/^(dr|doctor|prof|mr|mrs|ms)[.]?\s+/i, "");
  const [firstWord] = withoutHonorific.split(/\s+/);
  return firstWord || doctorName.trim();
}
