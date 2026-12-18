import { appointmentsService } from "@/services/appointments.service";
import {
  findSameDayDoctorBookings,
  type ExistingBookingLike,
} from "./same-day-booking.helpers";

/**
 * The patient's live bookings with this doctor on this date.
 *
 * `includeAllDoctors` because a doctor booking for a colleague is otherwise
 * scoped to their own calendar and would never see the booking it duplicates.
 * Shared by both booking forms so they warn about exactly the same thing.
 */
export async function lookupSameDayDoctorBookings(target: {
  patientId: string;
  doctorId: string;
  date: string;
}): Promise<ExistingBookingLike[]> {
  const response = await appointmentsService.getAppointments(
    {
      patientId: target.patientId,
      doctorId: target.doctorId,
      appointmentDate: target.date,
      includeAllDoctors: true,
    },
    { page: 1, pageSize: 50 },
  );
  return findSameDayDoctorBookings(response.data, target);
}
