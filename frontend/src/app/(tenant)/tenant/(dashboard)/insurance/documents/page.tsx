import { buildSeoMetadata } from "@/lib/seo";
import { InsuranceDocumentsPage } from "@/components/tenant/features/insurance/InsuranceDocumentsPage";

export const metadata = buildSeoMetadata({
  title: "Insurance Documents",
  description: "Upload, verify and manage payer-facing documents (insurance cards, reports, bills) in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <InsuranceDocumentsPage />;
}
