import { buildSeoMetadata } from "@/lib/seo";
import { DomainsPage } from "@/components/admin/pages/tenants/DomainsPage";

export const metadata = buildSeoMetadata({
  title: "Domains",
  description: "Manage domains in the Tenants area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <DomainsPage />;
}

