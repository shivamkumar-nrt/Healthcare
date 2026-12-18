import { buildSeoMetadata } from "@/lib/seo";
import { PatientRecordsPage } from "@/components/tenant/features/patient-portal/PatientRecordsPage";

export const metadata = buildSeoMetadata({
  title: "Records",
  description: "Access records through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientRecordsPage />;
}

