import { buildSeoMetadata } from "@/lib/seo";
import { SubscriptionManagementPage } from "@/components/tenant/features/subscription/SubscriptionManagementPage";

export const metadata = buildSeoMetadata({
  title: "Management",
  description: "Review and manage management in the Subscription workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SubscriptionManagementPage />;
}

