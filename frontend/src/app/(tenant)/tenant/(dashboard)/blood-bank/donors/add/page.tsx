import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDonorFormPage } from "@/components/tenant/features/blood-bank/BloodBankDonorFormPage";

export const metadata = buildSeoMetadata({
  title: "Add Blood Donor",
  description: "Register a new blood donor in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankDonorFormPage />;
}
