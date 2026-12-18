import { buildSeoMetadata } from "@/lib/seo";
import { ReferralsPage } from "@/components/tenant/features/opd/ReferralsPage";

export const metadata = buildSeoMetadata({
  title: "Referrals",
  description: "Review and manage referrals in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ReferralsPage />;
}

