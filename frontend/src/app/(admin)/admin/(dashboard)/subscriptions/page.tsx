import { buildSeoMetadata } from "@/lib/seo";
import { SubscriptionsListPage } from "@/components/admin/pages/subscriptions/SubscriptionsListPage";

export const metadata = buildSeoMetadata({
  title: "Subscriptions",
  description: "Manage subscriptions in the Subscriptions area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <SubscriptionsListPage />;
}

