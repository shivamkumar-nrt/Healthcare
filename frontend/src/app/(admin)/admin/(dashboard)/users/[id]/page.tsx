import { buildSeoMetadata } from "@/lib/seo";
import { ViewUserPage } from "@/components/admin/pages/users/ViewUserPage";

export const metadata = buildSeoMetadata({
  title: "User Details",
  description: "Manage user details in the Users area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ViewUserPage />;
}

