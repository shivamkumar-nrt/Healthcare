import { buildSeoMetadata } from "@/lib/seo";
import { CreatePlanPage } from "@/components/admin/pages/plans/CreatePlanPage";

export const metadata = buildSeoMetadata({
  title: "Create Plan",
  description: "Manage create plan in the Plans area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreatePlanPage />;
}

