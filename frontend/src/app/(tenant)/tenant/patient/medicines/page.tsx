import { buildSeoMetadata } from "@/lib/seo";
import { PatientPharmacyPage } from "@/components/tenant/features/patient-portal/PatientPharmacyPage";

export const metadata = buildSeoMetadata({
  title: "Pharmacy",
  description: "Order over-the-counter medicines through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientPharmacyPage />;
}
