import { buildSeoMetadata } from "@/lib/seo";
import { RateDiscountPage } from "@/components/tenant/features/pharmacy/masters/RateDiscountPage";

export const metadata = buildSeoMetadata({
  title: "Rates & Schemes",
  description: "Price list, trade schemes and party special rates in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <RateDiscountPage />;
}
