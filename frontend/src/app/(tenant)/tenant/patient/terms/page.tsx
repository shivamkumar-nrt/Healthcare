import { buildSeoMetadata } from "@/lib/seo";
import { PatientPortalLegalPage } from "@/components/legal/LegalDocumentView";

export const metadata = buildSeoMetadata({
  title: "Terms of Use",
  description: "The terms for using the clinic website, online booking and patient portal.",
});

export default function Page() {
  return <PatientPortalLegalPage kind="terms" />;
}
