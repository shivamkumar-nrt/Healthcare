import { buildSeoMetadata } from "@/lib/seo";
import { PharmacyReportsPage } from "@/components/tenant/features/pharmacy/PharmacyReportsPage";

export const metadata = buildSeoMetadata({
  title: "Pharmacy Reports",
  description:
    "Sales by item, category, operator, tender, prescriber or day, prescription conversion and closing stock in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PharmacyReportsPage />;
}
