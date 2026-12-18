import { buildSeoMetadata } from "@/lib/seo";
import { ERRegistrationPage } from "@/components/tenant/features/emergency/ERRegistrationPage";

export const metadata = buildSeoMetadata({
  title: "Register",
  description: "Review and manage register in the Emergency workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ERRegistrationPage />;
}

