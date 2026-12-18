import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankEligibilityPage } from "@/components/tenant/features/blood-bank/BloodBankEligibilityPage";

export const metadata = buildSeoMetadata({
  title: "Donor Eligibility",
  description: "Donor screenings and eligibility assessments in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankEligibilityPage />;
}
