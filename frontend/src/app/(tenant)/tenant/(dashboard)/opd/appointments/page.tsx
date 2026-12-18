import { buildSeoMetadata } from "@/lib/seo";
import { ScheduleCalendarPage } from "@/components/tenant/features/schedule/ScheduleCalendarPage";

export const metadata = buildSeoMetadata({
  title: "Appointments",
  description: "Review and manage appointments in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ScheduleCalendarPage />;
}


