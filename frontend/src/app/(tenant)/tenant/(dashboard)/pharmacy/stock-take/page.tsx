import { buildSeoMetadata } from "@/lib/seo";
import { StockTakePage } from "@/components/tenant/features/pharmacy/StockTakePage";

export const metadata = buildSeoMetadata({
  title: "Stock Take",
  description:
    "Count stock by rack, review variance and post approved adjustments in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <StockTakePage />;
}
