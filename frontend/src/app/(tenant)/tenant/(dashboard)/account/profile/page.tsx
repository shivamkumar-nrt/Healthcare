import { buildSeoMetadata } from "@/lib/seo";
import { TenantProfilePage } from "@/components/tenant/features/account/TenantProfilePage";

export const metadata = buildSeoMetadata({
  title: "Profile",
  description: "Review and manage profile in the Account workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantProfilePage />;
}

