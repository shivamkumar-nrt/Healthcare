import { buildSeoMetadata } from "@/lib/seo";
import { editRoleEditorRouteMode } from "@/components/roles/role-editor-route-mode";
import { CreateRolePage } from "@/components/admin/pages/users/CreateRolePage";

export const metadata = buildSeoMetadata({
  title: "Edit Role",
  description: "Manage edit role in the Users area of the admin console.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CreateRolePage {...editRoleEditorRouteMode(id)} />;
}

