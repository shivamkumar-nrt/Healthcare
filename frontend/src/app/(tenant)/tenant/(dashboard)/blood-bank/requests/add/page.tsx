import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankRequestFormPage } from "@/components/tenant/features/blood-bank/BloodBankRequestFormPage";

export const metadata = buildSeoMetadata({
  title: "New Blood Request",
  description: "Raise a blood component request in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankRequestFormPage />;
}
