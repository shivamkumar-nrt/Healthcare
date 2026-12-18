import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationSummaryPage } from "@/components/tenant/features/consultations/ConsultationSummaryPage";

export const metadata = buildSeoMetadata({
  title: "Consultation Summary",
  description: "Review and manage consultation summary in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ConsultationSummaryPage />;
}

