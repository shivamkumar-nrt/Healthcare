import { buildSeoMetadata } from "@/lib/seo";
import { PharmacyPOS } from "@/components/tenant/dashboard/shell/PharmacyPOS";

export const metadata = buildSeoMetadata({
  title: "POS",
  description: "Review and manage pos in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PharmacyPOS mode="page" />;
}

