import { buildSeoMetadata } from "@/lib/seo";
import { SettlementsPage } from "@/components/tenant/features/insurance/SettlementsPage";

export const metadata = buildSeoMetadata({
  title: "Settlements",
  description: "Track and record claim settlements in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SettlementsPage />;
}
