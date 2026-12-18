import { buildSeoMetadata } from "@/lib/seo";
import ForcePasswordChange from "@/components/admin/pages/auth/ForcePasswordChange";

export const metadata = buildSeoMetadata({
  title: "Force Password Change",
  description: "Securely access force password change.",
  isProtected: true,
});

export default function ForcePasswordChangePage() {
  return <ForcePasswordChange />;
}

