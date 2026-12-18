import { buildSeoMetadata } from "@/lib/seo";
import { OutstandingsPage } from "@/components/tenant/features/pharmacy/accounting/OutstandingsPage";

export const metadata = buildSeoMetadata({
  title: "Outstandings",
  description: "Debtor and creditor ageing from the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <OutstandingsPage />;
}
