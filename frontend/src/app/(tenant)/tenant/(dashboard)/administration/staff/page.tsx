import { buildSeoMetadata } from "@/lib/seo";
import { TenantStaffPage } from "@/components/tenant/features/team/TenantStaffPage";

export const metadata = buildSeoMetadata({
  title: "Staff",
  description: "Review and manage staff in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantStaffPage />;
}

