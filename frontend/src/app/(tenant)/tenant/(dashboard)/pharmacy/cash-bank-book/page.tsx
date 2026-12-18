import { buildSeoMetadata } from "@/lib/seo";
import { CashBankBookPage } from "@/components/tenant/features/pharmacy/accounting/CashBankBookPage";

export const metadata = buildSeoMetadata({
  title: "Cash & Bank Book",
  description: "Review cash and bank movement in the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CashBankBookPage />;
}
