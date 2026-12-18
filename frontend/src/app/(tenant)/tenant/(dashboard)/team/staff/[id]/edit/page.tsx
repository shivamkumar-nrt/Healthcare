import { buildSeoMetadata } from "@/lib/seo";
import { TenantStaffPage } from "@/components/tenant/features/team/TenantStaffPage";

export const metadata = buildSeoMetadata({
  title: "Edit Staff",
  description: "Edit a staff member in Klinivate EMR.",
  isProtected: true,
});

/** Kept for bookmarked edit links; the wizard modal opens over the list. */
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TenantStaffPage initialFormStaffId={id} />;
}
