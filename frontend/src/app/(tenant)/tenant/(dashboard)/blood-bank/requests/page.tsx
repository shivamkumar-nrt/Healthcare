import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankRequestsPage } from "@/components/tenant/features/blood-bank/BloodBankRequestsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Requests",
  description: "Manage blood component requests in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankRequestsPage />;
}
