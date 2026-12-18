import { buildSeoMetadata } from "@/lib/seo";
import { CashlessClaimsPage } from "@/components/tenant/features/insurance/CashlessClaimsPage";

export const metadata = buildSeoMetadata({
  title: "Cashless Claims",
  description: "Request, track and settle cashless payments directly from a patient's insurance card in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CashlessClaimsPage />;
}
