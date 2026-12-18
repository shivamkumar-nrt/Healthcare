import { buildSeoMetadata } from "@/lib/seo";
import { SalesDashboardPage } from "@/components/tenant/features/pharmacy/SalesDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Sales Dashboard",
  description: "Review and manage sales dashboard in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <SalesDashboardPage />;
}

