import { buildSeoMetadata } from "@/lib/seo";
import { ProfilePage } from "@/components/admin/pages/account/ProfilePage";

export const metadata = buildSeoMetadata({
  title: "Profile",
  description: "Manage profile in the Account area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ProfilePage />;
}

