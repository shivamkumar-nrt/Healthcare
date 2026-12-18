import { buildSeoMetadata } from "@/lib/seo";
import { TeleCRMSetupPage } from "@/components/tenant/features/settings/TeleCRMSetupPage";

export const metadata = buildSeoMetadata({
  title: "Integrations",
  description: "Review and manage integrations in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TeleCRMSetupPage />;
}

