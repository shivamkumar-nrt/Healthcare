import { buildSeoMetadata } from "@/lib/seo";
import { TenantsPage } from "@/components/admin/pages/tenants/TenantsPage";

export const metadata = buildSeoMetadata({
  title: "Tenants",
  description: "Manage tenants in the Tenants area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <TenantsPage />;
}

