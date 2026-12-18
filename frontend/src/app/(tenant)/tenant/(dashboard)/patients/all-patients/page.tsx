import { buildSeoMetadata } from "@/lib/seo";
import { PatientsListPage } from "@/components/tenant/features/patients/PatientsListPage";

export const metadata = buildSeoMetadata({
  title: "All Patients",
  description: "Review and manage all patients in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PatientsListPage />;
}

