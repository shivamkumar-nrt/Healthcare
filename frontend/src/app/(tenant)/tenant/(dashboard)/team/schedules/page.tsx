import { redirect } from "next/navigation";

/**
 * Schedules are no longer edited here: a doctor's or therapist's weekly
 * timings are set in their staff record (Edit Staff › Booking setup), which
 * writes the schedule booking reads. Old links land on the staff list.
 */
export default function RoutePage() {
  redirect("/administration/staff");
}
