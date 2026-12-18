import { buildSeoMetadata } from "@/lib/seo";
import { createRoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";
import { TenantCreateRolePage } from "@/components/tenant/features/team/TenantCreateRolePage";

export const metadata = buildSeoMetadata({
  title: "Create Role",
  description: "Review and manage create role in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantCreateRolePage {...createRoleEditorRouteMode()} />;
}

