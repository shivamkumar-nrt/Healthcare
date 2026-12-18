import { buildSeoMetadata } from "@/lib/seo";
import { DoctorsPage } from "@/components/tenant/features/clinic-frontend/DoctorsPage";
import { getServerPublicDoctors } from "@/services/clinic-public.server";

export const metadata = buildSeoMetadata({
  title: "Doctors",
  description: "Learn about doctors with Klinivate EMR.",
});

// Public clinic doctor data changes frequently; force fresh renders so schedule
// and profile updates are visible immediately after tenant-side edits.
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ dept?: string }>;
}) {
  const doctors = await getServerPublicDoctors();
  const { dept } = await searchParams;

  return <DoctorsPage doctors={doctors} selectedDepartment={dept} />;
}

