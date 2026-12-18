import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankInventoryPage } from "@/components/tenant/features/blood-bank/BloodBankInventoryPage";

export const metadata = buildSeoMetadata({
  title: "Blood Inventory",
  description: "Review blood component stock, quarantine and storage in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankInventoryPage />
    </Suspense>
  );
}
