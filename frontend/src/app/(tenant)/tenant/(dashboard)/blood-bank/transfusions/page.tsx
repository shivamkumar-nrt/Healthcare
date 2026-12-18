import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankTransfusionPage } from "@/components/tenant/features/blood-bank/BloodBankTransfusionPage";

export const metadata = buildSeoMetadata({
  title: "Transfusions",
  description: "Track transfusions, monitoring and reaction reports in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankTransfusionPage />
    </Suspense>
  );
}
