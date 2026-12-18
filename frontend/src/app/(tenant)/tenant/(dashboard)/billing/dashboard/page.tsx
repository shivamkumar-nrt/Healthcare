import { buildSeoMetadata } from "@/lib/seo";
import { BillingDashboardPage } from "@/components/tenant/features/billing/BillingDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Billing workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <BillingDashboardPage />;
}

