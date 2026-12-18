import { buildSeoMetadata } from "@/lib/seo";
import { ServicesPage } from "@/components/tenant/features/clinic-frontend/ServicesPage";

export const metadata = buildSeoMetadata({
  title: "Services",
  description: "Learn about services with Klinivate EMR.",
});

export default function Page() {
  return <ServicesPage />;
}

