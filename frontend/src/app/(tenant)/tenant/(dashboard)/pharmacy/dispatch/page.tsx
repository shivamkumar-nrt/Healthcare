import { buildSeoMetadata } from "@/lib/seo";
import { DispatchPage } from "@/components/tenant/features/pharmacy/transactions/DispatchPage";

export const metadata = buildSeoMetadata({
  title: "Dispatch & Delivery",
  description: "The home delivery log for the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DispatchPage />;
}
