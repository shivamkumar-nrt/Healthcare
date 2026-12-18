import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankDisposalPage } from "@/components/tenant/features/blood-bank/BloodBankDisposalPage";

export const metadata = buildSeoMetadata({
  title: "Blood Disposal",
  description: "Review, approve and carry out blood disposals in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankDisposalPage />
    </Suspense>
  );
}
