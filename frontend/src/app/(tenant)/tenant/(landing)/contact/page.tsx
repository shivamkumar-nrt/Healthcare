import { buildSeoMetadata } from "@/lib/seo";
import { ContactPage } from "@/components/tenant/features/clinic-frontend/ContactPage";

export const metadata = buildSeoMetadata({
  title: "Contact",
  description: "Learn about contact with Klinivate EMR.",
});

export default function Page() {
  return <ContactPage />;
}

