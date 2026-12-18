import { buildSeoMetadata } from "@/lib/seo";
import { AboutPage } from "@/components/tenant/features/clinic-frontend/AboutPage";
import { getServerPublicDoctors } from "@/services/clinic-public.server";

export const metadata = buildSeoMetadata({
  title: "About",
  description: "Learn about about with Klinivate EMR.",
});

export default async function Page() {
  const doctors = await getServerPublicDoctors();

  return <AboutPage doctors={doctors} />;
}

