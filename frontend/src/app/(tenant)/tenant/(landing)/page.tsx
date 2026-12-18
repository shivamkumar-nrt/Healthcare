import { buildSeoMetadata } from "@/lib/seo";
import { TenantLandingPage } from "@/components/tenant/features/clinic-frontend/TenantLandingPage";
import {
  getServerPublicCmsLanding,
  getServerPublicDoctors,
} from "@/services/clinic-public.server";

export const metadata = buildSeoMetadata({
  title: "Home",
  description: "Explore clinic services, doctors, appointments, and patient care information.",
});

export default async function LandingPage() {
  const doctors = await getServerPublicDoctors();
  const landing = await getServerPublicCmsLanding();

  return <TenantLandingPage doctors={doctors} landing={landing} />;
}

