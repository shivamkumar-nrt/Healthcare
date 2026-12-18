import { buildSeoMetadata } from "@/lib/seo";
import { QueriesPage } from "@/components/tenant/features/insurance/QueriesPage";

export const metadata = buildSeoMetadata({
  title: "Insurance Queries",
  description: "Track and respond to insurer/TPA queries raised against pre-authorizations and claims in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <QueriesPage />;
}
