import { buildSeoMetadata } from "@/lib/seo";
import { ViewTenantPage } from "@/components/admin/pages/tenants/ViewTenantPage";

export const metadata = buildSeoMetadata({
  title: "Tenant Details",
  description: "Manage tenant details in the Tenants area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ViewTenantPage />;
}

