import { buildSeoMetadata } from "@/lib/seo";
import { OrdersPage } from "@/components/tenant/features/pharmacy/transactions/OrdersPage";

export const metadata = buildSeoMetadata({
  title: "Orders & Rx Queue",
  description: "Prescriptions waiting to be dispensed and orders held for collection in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <OrdersPage />;
}
