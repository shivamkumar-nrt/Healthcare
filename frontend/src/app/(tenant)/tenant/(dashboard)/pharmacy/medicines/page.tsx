import { buildSeoMetadata } from "@/lib/seo";
import { MedicineListPage } from "@/components/tenant/features/pharmacy/MedicineListPage";

export const metadata = buildSeoMetadata({
  title: "Items",
  description: "Review and manage medicines in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <MedicineListPage />;
}

