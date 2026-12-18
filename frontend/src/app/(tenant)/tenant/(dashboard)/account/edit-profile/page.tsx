import { buildSeoMetadata } from "@/lib/seo";
import { TenantEditProfilePage } from "@/components/tenant/features/account/TenantEditProfilePage";

export const metadata = buildSeoMetadata({
  title: "Edit Profile",
  description: "Review and manage edit profile in the Account workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantEditProfilePage />;
}

