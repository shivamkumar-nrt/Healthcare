import { buildSeoMetadata } from "@/lib/seo";
import { SubscriptionAddOnsPage } from "@/components/admin/pages/subscriptions/SubscriptionAddOnsPage";

export const metadata = buildSeoMetadata({
  title: "Subscription Add-ons",
  description:
    "Manage subscription add-ons in the Subscriptions area of the admin console.",
  isProtected: true,
});

export default function RoutePage() {
  return <SubscriptionAddOnsPage />;
}
