import { buildSeoMetadata } from "@/lib/seo";
import { PatientPortalLegalPage } from "@/components/legal/LegalDocumentView";

export const metadata = buildSeoMetadata({
  title: "Privacy Policy",
  description: "How the clinic collects, uses and protects your personal and health information.",
});

export default function Page() {
  return <PatientPortalLegalPage kind="privacy" />;
}
