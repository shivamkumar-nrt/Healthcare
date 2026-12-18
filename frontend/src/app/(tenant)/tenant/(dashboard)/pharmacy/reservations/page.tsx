import { buildSeoMetadata } from "@/lib/seo";
import { ReservationsPage } from "@/components/tenant/features/pharmacy/ReservationsPage";

export const metadata = buildSeoMetadata({
  title: "Reservations",
  description:
    "Manage stock held for collection and the payment links raised against it in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReservationsPage />;
}
