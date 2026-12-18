import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTransferFormPage } from "@/components/tenant/features/blood-bank/BloodBankTransferFormPage";

export const metadata = buildSeoMetadata({
  title: "New Blood Transfer",
  description: "Create a draft transfer between two blood banks in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankTransferFormPage />;
}
