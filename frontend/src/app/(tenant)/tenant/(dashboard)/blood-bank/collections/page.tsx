import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankCollectionsPage } from "@/components/tenant/features/blood-bank/BloodBankCollectionsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Collections",
  description: "Review blood collections in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankCollectionsPage />;
}
