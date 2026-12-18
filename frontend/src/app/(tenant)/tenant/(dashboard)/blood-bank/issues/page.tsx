import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankIssuePage } from "@/components/tenant/features/blood-bank/BloodBankIssuePage";

export const metadata = buildSeoMetadata({
  title: "Blood Issue",
  description: "Issue reserved blood components and track what was handed over in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankIssuePage />
    </Suspense>
  );
}
