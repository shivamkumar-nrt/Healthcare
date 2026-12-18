import { buildSeoMetadata } from "@/lib/seo";
import { ReconciliationsPage } from "@/components/tenant/features/insurance/ReconciliationsPage";

export const metadata = buildSeoMetadata({
  title: "Reconciliation",
  description: "Match expected settlements against what the hospital's bank account actually received, in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReconciliationsPage />;
}
