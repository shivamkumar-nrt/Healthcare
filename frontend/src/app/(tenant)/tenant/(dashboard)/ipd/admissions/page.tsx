import { buildSeoMetadata } from "@/lib/seo";
import { AdmissionsListPage } from "@/components/tenant/features/ipd/AdmissionsListPage";

export const metadata = buildSeoMetadata({
  title: "Admissions",
  description: "Review and manage admissions in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <AdmissionsListPage />;
}

