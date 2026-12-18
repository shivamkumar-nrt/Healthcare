import { buildSeoMetadata } from "@/lib/seo";
import { EditLandingSectionPage } from "@/components/tenant/features/cms/EditLandingSectionPage";

export const metadata = buildSeoMetadata({
  title: "Edit Landing Page",
  description: "Review and manage edit landing page in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <EditLandingSectionPage />;
}

