import { buildSeoMetadata } from "@/lib/seo";
import { TransfersPage } from "@/components/tenant/features/pharmacy/TransfersPage";

export const metadata = buildSeoMetadata({
  title: "In Transit",
  description:
    "Track stock moving between branches and acknowledge what arrives, in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TransfersPage />;
}
