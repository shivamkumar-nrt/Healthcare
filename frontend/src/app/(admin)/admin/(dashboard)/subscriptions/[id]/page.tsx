import { buildSeoMetadata } from "@/lib/seo";
import { SubscriptionViewPage } from "@/components/admin/pages/subscriptions/SubscriptionViewPage";

export const metadata = buildSeoMetadata({
  title: "Subscription Details",
  description: "Manage subscription details in the Subscriptions area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <SubscriptionViewPage />;
}

