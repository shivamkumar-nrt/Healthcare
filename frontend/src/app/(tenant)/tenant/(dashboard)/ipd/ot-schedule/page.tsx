import { buildSeoMetadata } from "@/lib/seo";
import { OTSchedulePage } from "@/components/tenant/features/ipd/OTSchedulePage";

export const metadata = buildSeoMetadata({
  title: "Ot Schedule",
  description: "Review and manage ot schedule in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <OTSchedulePage />;
}

