import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { BookAppointmentPage } from "@/components/tenant/features/clinic-frontend/BookAppointmentPage";
import { getServerPublicDoctors } from "@/services/clinic-public.server";

export const metadata = buildSeoMetadata({
  title: "Book Appointment",
  description: "Learn about book appointment with Klinivate EMR.",
});

export default async function Page() {
  const doctors = await getServerPublicDoctors();

  return (
    <Suspense fallback={null}>
      <BookAppointmentPage publicDoctors={doctors} />
    </Suspense>
  );
}

