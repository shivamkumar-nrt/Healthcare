import { buildSeoMetadata } from "@/lib/seo";
import { DepartmentManagementPage } from "@/components/tenant/features/settings/DepartmentManagementPage";

export const metadata = buildSeoMetadata({
  title: "Departments",
  description: "Review and manage departments in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <DepartmentManagementPage />;
}

