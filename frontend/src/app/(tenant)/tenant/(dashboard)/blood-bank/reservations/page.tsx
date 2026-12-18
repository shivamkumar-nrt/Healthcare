import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankReservationsPage } from "@/components/tenant/features/blood-bank/BloodBankReservationsPage";

export const metadata = buildSeoMetadata({
  title: "Blood Reservations",
  description: "Reserve and release blood units in the Blood Bank workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BloodBankReservationsPage />;
}
