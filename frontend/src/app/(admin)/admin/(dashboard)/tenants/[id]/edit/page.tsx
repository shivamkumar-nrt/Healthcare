import { buildSeoMetadata } from "@/lib/seo";
import { CreateTenantPage } from "@/components/admin/pages/tenants/CreateTenantPage";

export const metadata = buildSeoMetadata({
  title: "Edit Tenant",
  description: "Manage edit tenant in the Tenants area of the admin console.",
  isProtected: true,
});

interface Props {
  params: Promise<{ id: string }>;
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  return <CreateTenantPage tenantId={id} />;
}

