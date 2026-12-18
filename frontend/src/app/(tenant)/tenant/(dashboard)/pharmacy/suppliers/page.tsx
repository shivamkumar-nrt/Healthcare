import { buildSeoMetadata } from "@/lib/seo";
import { SuppliersPage } from "@/components/tenant/features/pharmacy/SuppliersPage";

export const metadata = buildSeoMetadata({
  title: "Suppliers",
  description: "Review and manage suppliers in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SuppliersPage />;
}

