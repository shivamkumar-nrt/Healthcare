import { buildSeoMetadata } from "@/lib/seo";
import { createRoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";
import { CreateRolePage } from "@/components/admin/pages/users/CreateRolePage";

export const metadata = buildSeoMetadata({
  title: "Create Role",
  description: "Manage create role in the Users area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateRolePage {...createRoleEditorRouteMode()} />;
}

