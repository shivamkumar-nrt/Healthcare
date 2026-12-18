import { buildSeoMetadata } from "@/lib/seo";
import { TenantStaffPage } from "@/components/tenant/features/team/TenantStaffPage";

export const metadata = buildSeoMetadata({
  title: "Staff Details",
  description: "Review a staff member in Klinivate EMR.",
  isProtected: true,
});

/**
 * Kept for existing deep links, such as a global search result. The staff record
 * opens in the wizard modal over the list rather than on a page of its own.
 */
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TenantStaffPage initialFormStaffId={id} />;
}
