import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationLayoutSettings } from "@/components/tenant/features/settings/ConsultationLayoutSettings";

export const metadata = buildSeoMetadata({
  title: "Consultation Layout",
  description:
    "Configure which consultation accordion sections appear and whether they open by default in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ConsultationLayoutSettings />;
}
