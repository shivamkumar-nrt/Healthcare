import { buildSeoMetadata } from "@/lib/seo";
import { CreateTenantPage } from "@/components/admin/pages/tenants/CreateTenantPage";

export const metadata = buildSeoMetadata({
  title: "Create Tenant",
  description: "Manage create tenant in the Tenants area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateTenantPage />;
}

