import { buildSeoMetadata } from "@/lib/seo";
import { PurchaseReturnsPage } from "@/components/tenant/features/pharmacy/PurchaseReturnsPage";

export const metadata = buildSeoMetadata({
  title: "Purchase Returns",
  description:
    "Track debit notes raised to distributors and the credit against them in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PurchaseReturnsPage />;
}
