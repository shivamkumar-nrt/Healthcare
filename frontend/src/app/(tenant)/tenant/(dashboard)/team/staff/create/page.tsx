import { buildSeoMetadata } from "@/lib/seo";
import { TenantStaffPage } from "@/components/tenant/features/team/TenantStaffPage";

export const metadata = buildSeoMetadata({
  title: "Add Staff",
  description: "Register a staff member in Klinivate EMR.",
  isProtected: true,
});

/**
 * Staff creation moved into a modal over the list. This route is kept so the
 * setup guide's call to action and any bookmarked link still work — it renders
 * the list with the registration wizard already open.
 */
export default function Page() {
  return <TenantStaffPage initialFormMode="create" />;
}
