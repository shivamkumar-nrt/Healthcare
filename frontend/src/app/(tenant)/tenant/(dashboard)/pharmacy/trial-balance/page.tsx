import { buildSeoMetadata } from "@/lib/seo";
import { TrialBalancePage } from "@/components/tenant/features/pharmacy/accounting/TrialBalancePage";

export const metadata = buildSeoMetadata({
  title: "Trial Balance",
  description: "Closing trial balance and group summary for the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TrialBalancePage />;
}
