import { buildSeoMetadata } from "@/lib/seo";
import { GstReturnsPage } from "@/components/tenant/features/pharmacy/GstReturnsPage";

export const metadata = buildSeoMetadata({
  title: "GST & Tally",
  description:
    "Build GSTR-1 and GSTR-3B, review the purchase register and export Tally vouchers in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <GstReturnsPage />;
}
