import { buildSeoMetadata } from "@/lib/seo";
import { CompanyMasterPage } from "@/components/tenant/features/pharmacy/masters/CompanyMasterPage";

export const metadata = buildSeoMetadata({
  title: "Companies",
  description: "The manufacturer master for the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CompanyMasterPage />;
}
