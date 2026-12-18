import { buildSeoMetadata } from "@/lib/seo";
import { DoctorProfilePage } from "@/components/tenant/features/clinic-frontend/DoctorProfilePage";
import { getServerPublicDoctorProfile } from "@/services/clinic-public.server";

export const metadata = buildSeoMetadata({
  title: "Doctor Details",
  description: "Learn about doctor details with Klinivate EMR.",
});

// Public clinic doctor data changes frequently; force fresh renders so schedule
// and profile updates are visible immediately after tenant-side edits.
export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const doctor = await getServerPublicDoctorProfile(id);

  return <DoctorProfilePage doctor={doctor} />;
}

