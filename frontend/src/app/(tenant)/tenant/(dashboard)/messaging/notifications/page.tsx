import { buildSeoMetadata } from "@/lib/seo";
import { TenantNotificationSettings } from "@/components/tenant/features/settings/TenantNotificationSettings";

export const metadata = buildSeoMetadata({
  title: "Channel Settings",
  description:
    "Set up WhatsApp, SMS and email for your clinic in Klinivate EMR.",
  isProtected: true,
});

// The same screen as Administration → Notifications, reached from the
// Communication menu where the templates that use these channels live.
export default function RoutePage() {
  return <TenantNotificationSettings />;
}
