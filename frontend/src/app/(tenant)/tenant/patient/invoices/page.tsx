import { buildSeoMetadata } from "@/lib/seo";
import { PatientInvoicesPage } from "@/components/tenant/features/patient-portal/PatientInvoicesPage";

export const metadata = buildSeoMetadata({
  title: "Invoices",
  description: "Access invoices through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientInvoicesPage />;
}

