import { buildSeoMetadata } from "@/lib/seo";
import { ReimbursementClaimsPage } from "@/components/tenant/features/insurance/ReimbursementClaimsPage";

export const metadata = buildSeoMetadata({
  title: "Reimbursement Claims",
  description: "Track and settle claims where the patient paid the bill directly and is claiming reimbursement from the insurer/TPA, in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReimbursementClaimsPage />;
}
