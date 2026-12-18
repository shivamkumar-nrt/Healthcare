import { buildSeoMetadata } from "@/lib/seo";
import { ClinicLegalPage } from "@/components/legal/LegalDocumentView";

export const metadata = buildSeoMetadata({
  title: "Privacy Policy",
  description: "How the clinic collects, uses and protects your personal and health information.",
});

export default function Page() {
  return <ClinicLegalPage kind="privacy" />;
}
