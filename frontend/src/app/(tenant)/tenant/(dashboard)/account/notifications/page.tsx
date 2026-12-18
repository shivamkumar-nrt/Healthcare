import { buildSeoMetadata } from "@/lib/seo";
import { NotificationsPage } from "@/components/tenant/features/notifications/NotificationsPage";

export const metadata = buildSeoMetadata({
  title: "Notifications",
  description: "Every notification you received in Klinivate EMR, a page at a time.",
  isProtected: true,
});

export default function RoutePage() {
  return <NotificationsPage />;
}
