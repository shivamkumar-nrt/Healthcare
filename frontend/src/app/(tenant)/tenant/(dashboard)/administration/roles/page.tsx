import { buildSeoMetadata } from "@/lib/seo";
import { TenantRolesPage } from "@/components/tenant/features/team/TenantRolesPage";

export const metadata = buildSeoMetadata({
  title: "Roles",
  description: "Review and manage roles in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantRolesPage />;
}

