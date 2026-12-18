import { buildSeoMetadata } from "@/lib/seo";
import { LabOrdersSheetPage } from "@/components/tenant/features/consultations/LabOrdersSheetPage";

export const metadata = buildSeoMetadata({
  title: "Consultation Lab Orders",
  description: "Review and manage consultation lab orders in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <LabOrdersSheetPage />;
}

