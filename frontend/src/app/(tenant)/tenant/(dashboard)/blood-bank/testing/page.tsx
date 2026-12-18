import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTestingPage } from "@/components/tenant/features/blood-bank/BloodBankTestingPage";

export const metadata = buildSeoMetadata({
  title: "Blood Unit Testing",
  description: "Record, verify and release tested blood units in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankTestingPage />;
}
