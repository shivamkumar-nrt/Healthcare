import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankReportsPage } from "@/components/tenant/features/blood-bank/BloodBankReportsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Bank Reports",
  description: "Browse and export Blood Bank reports in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankReportsPage />;
}
