import { buildSeoMetadata } from "@/lib/seo";
import { PharmacyIssuePage } from "@/components/tenant/features/ipd/PharmacyIssuePage";

export const metadata = buildSeoMetadata({
  title: "Pharmacy Issue",
  description: "Issue medicines from pharmacy stock to admitted patients in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <PharmacyIssuePage />;
}
