import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDonorsPage } from "@/components/tenant/features/blood-bank/BloodBankDonorsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Donors",
  description: "Register, screen and review blood donors in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankDonorsPage />;
}
