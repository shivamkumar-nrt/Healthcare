import { PharmaciesPage } from "@/components/tenant/features/pharmacy/PharmaciesPage";

export const metadata = {
  title: "Pharmacies",
  description: "Manage pharmacy locations in the Pharmacy workspace of Klinivate EMR.",
};

export default function Page() {
  return <PharmaciesPage />;
}
