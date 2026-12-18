import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankBankFormPage } from "@/components/tenant/features/blood-bank/BloodBankBankFormPage";

export const metadata = buildSeoMetadata({
  title: "Add Blood Bank",
  description: "Create a blood bank in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankBankFormPage />;
}
