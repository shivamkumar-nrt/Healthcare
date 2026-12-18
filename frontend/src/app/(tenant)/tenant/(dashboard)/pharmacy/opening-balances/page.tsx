import { buildSeoMetadata } from "@/lib/seo";
import { OpeningBalancesPage } from "@/components/tenant/features/pharmacy/stock/OpeningBalancesPage";

export const metadata = buildSeoMetadata({
  title: "Opening Balances",
  description: "Correct batch and stock opening figures in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <OpeningBalancesPage />;
}
