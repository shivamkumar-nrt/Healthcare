import { buildSeoMetadata } from "@/lib/seo";
import { PatientInvoiceDetailPage } from "@/components/tenant/features/patient-portal/PatientInvoiceDetailPage";

export const metadata = buildSeoMetadata({
  title: "Invoice Details",
  description: "Access invoice details through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientInvoiceDetailPage />;
}

