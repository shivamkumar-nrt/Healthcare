import { buildSeoMetadata } from "@/lib/seo";
import { CreateAppointmentPage } from "@/components/tenant/features/schedule/CreateAppointmentPage";

export const metadata = buildSeoMetadata({
  title: "Edit Appointment",
  description: "Review and manage edit appointment in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreateAppointmentPage />;
}


