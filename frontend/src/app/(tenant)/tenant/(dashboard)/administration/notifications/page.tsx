import { buildSeoMetadata } from "@/lib/seo";
import { TenantNotificationSettings } from "@/components/tenant/features/settings/TenantNotificationSettings";

export const metadata = buildSeoMetadata({
  title: "Notifications",
  description: "Review and manage notifications in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantNotificationSettings />;
}

