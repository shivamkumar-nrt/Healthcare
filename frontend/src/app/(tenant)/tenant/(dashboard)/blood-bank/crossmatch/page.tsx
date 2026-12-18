import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankCrossMatchPage } from "@/components/tenant/features/blood-bank/BloodBankCrossMatchPage";

export const metadata = buildSeoMetadata({
  title: "Cross-match",
  description: "Record and verify blood cross-matches in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankCrossMatchPage />;
}
