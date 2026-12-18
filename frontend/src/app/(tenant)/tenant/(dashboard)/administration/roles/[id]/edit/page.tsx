import { buildSeoMetadata } from "@/lib/seo";
import { editRoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";
import { TenantCreateRolePage } from "@/components/tenant/features/team/TenantCreateRolePage";

export const metadata = buildSeoMetadata({
  title: "Edit Role",
  description: "Review and manage edit role in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TenantCreateRolePage {...editRoleEditorRouteMode(id)} />;
}

