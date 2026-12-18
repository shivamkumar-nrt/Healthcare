import { buildSeoMetadata } from "@/lib/seo";
import { BedManagementPage } from "@/components/tenant/features/ipd/BedManagementPage";

export const metadata = buildSeoMetadata({
  title: "Beds",
  description: "Review and manage beds in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BedManagementPage />;
}

