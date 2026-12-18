import { buildSeoMetadata } from "@/lib/seo";
import { TPAListPage } from "@/components/tenant/features/insurance/TPAListPage";

export const metadata = buildSeoMetadata({
  title: "TPA Management",
  description: "Manage third party administrator (TPA) masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TPAListPage />;
}
