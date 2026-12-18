import { buildSeoMetadata } from "@/lib/seo";
import { TeleCRMSetupPage } from "@/components/tenant/features/settings/TeleCRMSetupPage";

export const metadata = buildSeoMetadata({
  title: "Telecrm",
  description: "Review and manage telecrm in the Settings workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TeleCRMSetupPage />;
}

