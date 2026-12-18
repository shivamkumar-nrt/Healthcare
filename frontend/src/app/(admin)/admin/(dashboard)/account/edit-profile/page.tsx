import { buildSeoMetadata } from "@/lib/seo";
import { EditProfilePage } from "@/components/admin/pages/account/EditProfilePage";

export const metadata = buildSeoMetadata({
  title: "Edit Profile",
  description: "Manage edit profile in the Account area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <EditProfilePage />;
}

