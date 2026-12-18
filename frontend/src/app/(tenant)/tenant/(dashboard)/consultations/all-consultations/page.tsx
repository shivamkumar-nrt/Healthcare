import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationsListPage } from "@/components/tenant/features/consultations/ConsultationsListPage";

export const metadata = buildSeoMetadata({
  title: "All Consultations",
  description: "Review and manage all consultations in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ConsultationsListPage />;
}

