import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTransfersPage } from "@/components/tenant/features/blood-bank/BloodBankTransfersPage";

export const metadata = buildSeoMetadata({
  title: "Blood Transfers",
  description: "Move blood components between blood banks of your hospital in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankTransfersPage />
    </Suspense>
  );
}
