import { buildSeoMetadata } from "@/lib/seo";
import { LabOrdersSheetPage } from "@/components/tenant/features/consultations/LabOrdersSheetPage";

export const metadata = buildSeoMetadata({
  title: "All Consultation Lab Orders",
  description: "Review and manage all consultation lab orders in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <LabOrdersSheetPage />;
}

