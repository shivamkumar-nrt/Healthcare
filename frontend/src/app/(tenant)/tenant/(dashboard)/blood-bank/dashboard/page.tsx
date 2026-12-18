import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDashboardPage } from "@/components/tenant/features/blood-bank/BloodBankDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Dashboard",
  description: "Stock, alerts, donors and expiry overview for the Blood Bank in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankDashboardPage />;
}
