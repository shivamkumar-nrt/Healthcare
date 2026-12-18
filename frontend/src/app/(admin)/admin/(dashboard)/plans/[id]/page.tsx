import { buildSeoMetadata } from "@/lib/seo";
import { ViewPlanPage } from "@/components/admin/pages/plans/ViewPlanPage";

export const metadata = buildSeoMetadata({
  title: "Plan Details",
  description: "Manage plan details in the Plans area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ViewPlanPage />;
}

