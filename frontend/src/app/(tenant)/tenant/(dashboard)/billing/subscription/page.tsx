import { buildSeoMetadata } from "@/lib/seo";
import { SubscriptionManagementPage } from "@/components/tenant/features/subscription/SubscriptionManagementPage";

export const metadata = buildSeoMetadata({
  title: "Subscription",
  description: "Review and manage subscription in the Billing workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SubscriptionManagementPage />;
}

