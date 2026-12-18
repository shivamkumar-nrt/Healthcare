import { buildSeoMetadata } from "@/lib/seo";
import { NewAdmissionRoutePage } from "@/components/tenant/features/ipd/NewAdmissionPage";

export const metadata = buildSeoMetadata({
  title: "Create Admission",
  description: "Review and manage create admission in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <NewAdmissionRoutePage />;
}

