import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { BloodBankExpiryPage } from "@/components/tenant/features/blood-bank/BloodBankExpiryPage";

export const metadata = buildSeoMetadata({
  title: "Blood Expiry",
  description: "Track near-expiry and expired blood components in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <BloodBankExpiryPage />
    </Suspense>
  );
}
