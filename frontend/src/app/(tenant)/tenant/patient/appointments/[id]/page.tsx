import { buildSeoMetadata } from "@/lib/seo";
import { PatientAppointmentDetailPage } from "@/components/tenant/features/patient-portal/PatientAppointmentDetailPage";

export const metadata = buildSeoMetadata({
  title: "Appointment Details",
  description: "Access appointment details through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientAppointmentDetailPage />;
}

