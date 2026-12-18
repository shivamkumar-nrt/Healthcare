import { buildSeoMetadata } from "@/lib/seo";
import { CreateUserPage } from "@/components/admin/pages/users/CreateUserPage";

export const metadata = buildSeoMetadata({
  title: "Edit User",
  description: "Manage edit user in the Users area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateUserPage />;
}

