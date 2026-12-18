import { buildSeoMetadata } from "@/lib/seo";
import { FeaturesListPage } from "@/components/admin/pages/plans/FeaturesListPage";

export const metadata = buildSeoMetadata({
  title: "Features",
  description: "Manage features in the Plans area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <FeaturesListPage />;
}

