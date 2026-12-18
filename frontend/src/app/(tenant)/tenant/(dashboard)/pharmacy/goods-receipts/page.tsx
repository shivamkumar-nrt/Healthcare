import { buildSeoMetadata } from "@/lib/seo";
import { GoodsReceiptsPage } from "@/components/tenant/features/pharmacy/GoodsReceiptsPage";

export const metadata = buildSeoMetadata({
  title: "GRN Register",
  description:
    "Review goods receipts against purchase orders and distributor bills in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <GoodsReceiptsPage />;
}
