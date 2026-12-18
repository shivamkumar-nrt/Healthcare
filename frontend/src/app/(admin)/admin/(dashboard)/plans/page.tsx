import { buildSeoMetadata } from "@/lib/seo";
import { PlansListPage } from "@/components/admin/pages/plans/PlansListPage";

export const metadata = buildSeoMetadata({
  title: "Plans",
  description: "Manage plans in the Plans area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <PlansListPage />;
}

