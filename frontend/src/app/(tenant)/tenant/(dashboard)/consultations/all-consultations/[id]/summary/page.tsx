import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationSummaryPage } from "@/components/tenant/features/consultations/ConsultationSummaryPage";

export const metadata = buildSeoMetadata({
  title: "All Consultation Summary",
  description: "Review and manage all consultation summary in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ConsultationSummaryPage />;
}

