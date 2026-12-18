import { buildSeoMetadata } from "@/lib/seo";
import { RolesPage } from "@/components/admin/pages/users/RolesPage";

export const metadata = buildSeoMetadata({
  title: "Roles",
  description: "Manage roles in the Users area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <RolesPage />;
}

