/**
 * Booking the same patient with the same doctor twice on one day.
 *
 * Reported from the OPD calendar: Durgesh Nai had four appointments with
 * Mayank Sharma on the same morning, and nothing at booking time said so. The
 * booking forms now warn — without refusing, because a second visit on the same
 * day can be genuine (a review after a test, a dressing after a procedure).
 */

/** The fields of an appointment this check reads, as the list API returns them. */
export interface ExistingBookingLike {
  id: string;
  patientId: string;
  doctorId: string;
  appointmentDate: string;
  startTime: string;
  status: string;
}

/**
 * A booking that fell away does not make a new one a duplicate: rebooking a
 * patient whose appointment was cancelled, or who did not turn up, is the
 * normal thing to do.
 */
const NOT_A_DUPLICATE = new Set(["cancelled", "no_show"]);

/**
 * The patient's live bookings with this doctor on this date, earliest first.
 *
 * Filters again locally even though the request is already narrowed to the
 * patient, doctor and date, so the warning can never name a booking that does
 * not match all three.
 */
export function findSameDayDoctorBookings<T extends ExistingBookingLike>(
  bookings: readonly T[],
  target: { patientId: string; doctorId: string; date: string },
): T[] {
  return bookings
    .filter(
      (booking) =>
        booking.patientId === target.patientId &&
        booking.doctorId === target.doctorId &&
        booking.appointmentDate.slice(0, 10) === target.date &&
        !NOT_A_DUPLICATE.has(booking.status),
    )
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

/**
 * "Durgesh Nai already has 4 appointments with Mayank Sharma on 18 Sept at
 * 9:55 AM, 10:10 AM, 10:20 AM and 10:40 AM."
 */
export function describeSameDayDoctorBookings(input: {
  count: number;
  patientName: string;
  doctorName: string;
  dateLabel: string;
  times: string[];
}): string {
  const { count, patientName, doctorName, dateLabel, times } = input;
  const noun = count === 1 ? "an appointment" : `${count} appointments`;
  const timeList =
    times.length <= 1
      ? times.join("")
      : `${times.slice(0, -1).join(", ")} and ${times[times.length - 1]}`;
  return `${patientName} already has ${noun} with ${doctorName} on ${dateLabel}${
    timeList ? ` at ${timeList}` : ""
  }.`;
}
