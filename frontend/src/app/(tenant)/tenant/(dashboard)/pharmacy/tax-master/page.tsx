import { buildSeoMetadata } from "@/lib/seo";
import { TaxMasterPage } from "@/components/tenant/features/pharmacy/TaxMasterPage";

export const metadata = buildSeoMetadata({
  title: "Tax Master",
  description:
    "Maintain HSN-wise GST rates with effective-from dates in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TaxMasterPage />;
}
