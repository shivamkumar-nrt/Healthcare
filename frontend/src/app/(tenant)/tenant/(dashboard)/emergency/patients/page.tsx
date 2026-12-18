import { buildSeoMetadata } from "@/lib/seo";
import { ERPatientsPage } from "@/components/tenant/features/emergency/ERPatientsPage";

export const metadata = buildSeoMetadata({
  title: "Patients",
  description: "Review and manage patients in the Emergency workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ERPatientsPage />;
}

